import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {ourGicon} from './icons.js';

const NOTIFICATION_DISPLAY_SECONDS = 6;

/** Drives the notch preview and the cards in its control panel. */
export class Notch {
    constructor(island) {
        this._island = island;
        this._state = 'idle';
        this._mediaSource = null;
        this._notificationQueue = [];
        this._notificationTimeoutId = 0;
        // notification -> its 'destroy' handler id, for every notification
        // currently in _notificationQueue (queued or showing). Lets us
        // notice a notification withdrawn/destroyed out from under us
        // (source app pulls it, or the user dismisses the native banner
        // when suppress-banners is off) instead of later calling
        // .activate() or reading properties off an already-disposed object.
        this._notificationDestroyIds = new Map();

    }

    /**
     * Lets the media card's play/pause/next/previous buttons act on the
     * player MediaSource is currently tracking. Pass null when media is
     * disabled or the extension is tearing down.
     * @param {import('./mediaSource.js').MediaSource|null} mediaSource
     */
    setMediaSource(mediaSource) {
        this._mediaSource = mediaSource;
    }

    get canPresentNotification() {
        return this._state === 'idle' && this._island.isShowingActivity;
    }

    /**
     * Renders (or clears) the now-playing card from a MediaSource
     * 'playback-changed' event.
     * @param {string} title
     * @param {string} artist
     * @param {string} artUrl MPRIS cover art URI
     * @param {'Playing'|'Paused'|'Stopped'} status
     * @param {number} positionMs
     * @param {number} lengthMs
     */
    onMediaChanged(title, artist, artUrl, status, positionMs, lengthMs) {
        if (status === 'Stopped') {
            // Media always wins while playing, but it never discards a
            // notification that was waiting (or mid-display) behind it —
            // resume the queue instead of dropping straight to idle.
            if (this._notificationQueue.length > 0)
                this._showNextNotification();
            else
                this.setState('idle');
            return;
        }

        const card = this._buildMediaCard(title, artist, artUrl, status, positionMs, lengthMs);
        this.setState('media', card, title || artist);
    }

    /**
     * Queues a mirrored notification. Shown immediately (6s) if the pill is
     * idle; if media is playing or another notification is already showing,
     * it waits its turn — media is never interrupted (Review Focus item).
     * @param {import('resource:///org/gnome/shell/ui/messageTray.js').Notification} notification
     */
    onNotificationAdded(notification) {
        try {
            const destroyId = notification.connect('destroy',
                () => this._onNotificationExternallyDestroyed(notification));
            this._notificationDestroyIds.set(notification, destroyId);
        } catch (e) {
            console.error(`dynamic-notch: destroy-tracking connect() failed, continuing without it: ${e}`);
        }

        this._notificationQueue.push(notification);

        if (this._state === 'idle')
            this._showNextNotification();
    }

    // The notification's source withdrew/destroyed it (app pulled it, or —
    // if the user has suppress-banners off, since it now defaults to on —
    // they dismissed the still visible native GNOME banner for the same
    // shared Notification object). Drop it from wherever it is without
    // touching it further: calling .activate() on it now would hit an
    // already-disposed GObject.
    _onNotificationExternallyDestroyed(notification) {
        this._untrackNotificationDestroy(notification);

        const index = this._notificationQueue.indexOf(notification);
        if (index === -1)
            return; // already removed via click/timer/clearNotifications

        if (index === 0 && this._state === 'notification') {
            // It's the one currently on screen — advance like a timer
            // expiry would, just without shifting through _advanceNotification
            // (that calls .activate(), which we must not do here).
            this._notificationQueue.shift();
            this._showNextNotification();
        } else {
            this._notificationQueue.splice(index, 1);
        }
    }

    _untrackNotificationDestroy(notification) {
        const destroyId = this._notificationDestroyIds.get(notification);
        if (destroyId !== undefined) {
            notification.disconnect(destroyId);
            this._notificationDestroyIds.delete(notification);
        }
    }

    /**
     * Drops every queued/showing notification without activating them —
     * used when notifications are disabled live via prefs. Leaves 'media'
     * state untouched; only reverts to idle if a notification was showing.
     */
    clearNotifications() {
        for (const notification of this._notificationQueue)
            this._untrackNotificationDestroy(notification);
        this._notificationQueue = [];
        if (this._state === 'notification')
            this.setState('idle');
    }

    _showNextNotification() {
        this._clearNotificationTimeout();

        if (this._notificationQueue.length === 0) {
            this.setState('idle');
            return;
        }

        const notification = this._notificationQueue[0];
        const card = this._buildNotificationCard(notification);
        this.setState('notification', card, notification.title || notification.body || '');
        this._notificationTimeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT, NOTIFICATION_DISPLAY_SECONDS, () => {
                this._notificationTimeoutId = 0;
                this._advanceNotification();
                return GLib.SOURCE_REMOVE;
            });
    }

    // Drops the currently-shown notification (its time is up, or it was
    // clicked) and shows whatever is queued behind it, if anything.
    _advanceNotification() {
        const shown = this._notificationQueue.shift();
        if (shown)
            this._untrackNotificationDestroy(shown);
        this._showNextNotification();
    }

    _clearNotificationTimeout() {
        if (this._notificationTimeoutId) {
            GLib.source_remove(this._notificationTimeoutId);
            this._notificationTimeoutId = 0;
        }
    }

    _buildNotificationCard(notification) {
        const box = new St.BoxLayout({
            style_class: 'dynamic-notch-notification-card',
            reactive: true,
            vertical: false,
        });
        if (notification.gicon) {
            box.add_child(new St.Icon({
                style_class: 'dynamic-notch-notification-icon',
                gicon: notification.gicon,
                icon_size: 32,
            }));
        }

        const info = new St.BoxLayout({vertical: true, x_expand: true});
        info.add_child(new St.Label({
            style_class: 'dynamic-notch-notification-title',
            text: notification.title ?? '',
        }));
        const body = notification.body ?? '';
        if (body) {
            info.add_child(new St.Label({
                style_class: 'dynamic-notch-notification-body',
                text: body,
            }));
        }
        box.add_child(info);

        box.connect('button-press-event', () => {
            notification.activate();
            // For a non-resident notification (the common case), activate()
            // already called destroy() synchronously above, which already
            // ran through _onNotificationExternallyDestroyed() and advanced
            // the queue — doing it again here would double-advance (and the
            // notification object is now disposed). Only advance manually
            // for the resident case, where activate() deliberately doesn't
            // destroy it and nothing else will move the queue along.
            if (this._notificationQueue[0] === notification)
                this._advanceNotification();
            return Clutter.EVENT_STOP;
        });

        return box;
    }

    _buildMediaCard(title, artist, artUrl, status, positionMs, lengthMs) {
        const card = new St.BoxLayout({
            style_class: 'dynamic-notch-media-card',
            vertical: false,
        });

        // Players commonly cache their artwork and give us a local file URI.
        const musicIcon = ourGicon('music');
        const cover = artUrl?.startsWith('file://') ? Gio.File.new_for_uri(artUrl) : null;
        const artwork = cover?.is_native() ? new Gio.FileIcon({file: cover}) : null;
        const art = new St.Bin({
            style_class: 'dynamic-notch-media-art',
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({
                style_class: artwork ? 'dynamic-notch-cover' : 'dynamic-notch-media-art-icon',
                gicon: artwork ?? musicIcon,
                fallback_gicon: musicIcon,
                icon_size: artwork ? 52 : 19,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            }),
        });
        card.add_child(art);

        const info = new St.BoxLayout({
            style_class: 'dynamic-notch-media-info',
            vertical: true,
            x_expand: true,
        });
        const track = new St.Label({style_class: 'dynamic-notch-media-title', text: title || 'Unknown'});
        track.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        info.add_child(track);
        if (artist) {
            const byline = new St.Label({style_class: 'dynamic-notch-media-artist', text: artist});
            byline.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            info.add_child(byline);
        }

        // The track fills the info column up to the transport buttons. The fill
        // spans the track and is scaled to the played fraction from its left
        // edge: no allocation reads, no signals or laters to clean up when the
        // card is rebuilt on the next track update.
        const progressTrack = new St.Widget({
            style_class: 'dynamic-notch-media-progress-track',
            layout_manager: new Clutter.BinLayout(),
        });
        const fraction = lengthMs > 0 ? Math.min(Math.max(positionMs / lengthMs, 0), 1) : 0;
        progressTrack.add_child(new St.Widget({
            style_class: 'dynamic-notch-media-progress-fill',
            x_expand: true,
            scale_x: fraction,
        }));
        info.add_child(progressTrack);

        card.add_child(info);
        card.add_child(this._buildMediaControls(status));

        return card;
    }

    _buildMediaControls(status) {
        const controls = new St.BoxLayout({
            style_class: 'dynamic-notch-media-controls',
            vertical: false,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const previousButton = new St.Button({
            style_class: 'dynamic-notch-media-button',
            accessible_name: _('Previous track'),
            can_focus: true,
            track_hover: true,
            child: new St.Icon({style_class: 'dynamic-notch-media-icon', gicon: ourGicon('prev')}),
        });
        previousButton.connect('clicked', () => this._mediaSource?.previous());

        const playPauseButton = new St.Button({
            style_class: 'dynamic-notch-media-button dynamic-notch-media-button-primary',
            accessible_name: status === 'Playing' ? _('Pause') : _('Play'),
            can_focus: true,
            track_hover: true,
            child: new St.Icon({
                style_class: 'dynamic-notch-media-icon',
                gicon: ourGicon(status === 'Playing' ? 'pause' : 'play'),
            }),
        });
        playPauseButton.connect('clicked', () => this._mediaSource?.playPause());

        const nextButton = new St.Button({
            style_class: 'dynamic-notch-media-button',
            accessible_name: _('Next track'),
            can_focus: true,
            track_hover: true,
            child: new St.Icon({style_class: 'dynamic-notch-media-icon', gicon: ourGicon('next')}),
        });
        nextButton.connect('clicked', () => this._mediaSource?.next());

        controls.add_child(previousButton);
        controls.add_child(playPauseButton);
        controls.add_child(nextButton);
        return controls;
    }

    /**
     * @param {'idle'|'media'|'notification'} state
     * @param {Clutter.Actor} [content] actor to show in the popup menu
     * @param {string} [activity] one-line summary for the preview
     */
    setState(state, content = null, activity = '') {
        // A 'media' (or external 'idle') call always wins and must not
        // leave a stale 6s timer around to later yank the state back to
        // 'notification' out from under it; _showNextNotification() clears
        // and re-sets this itself when it's the one driving the state.
        if (state !== 'notification')
            this._clearNotificationTimeout();

        this._state = state;
        this._island.setCard(content, activity, state === 'notification');
    }

    destroy() {
        this._clearNotificationTimeout();
        for (const notification of this._notificationQueue)
            this._untrackNotificationDestroy(notification);
        this._notificationQueue = [];
        this._notificationDestroyIds = null;

        this._island = null;
        this._mediaSource = null;
    }
}
