import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {formatTime} from './formatting.js';

const PROGRESS_BAR_WIDTH = 180;
const NOTIFICATION_DISPLAY_SECONDS = 6;

// TEMPORARY diagnostic side-channel, independent of console.log/journald:
// four straight rounds of console.log-based tracing showed the exact same
// cutoff point inside onNotificationAdded() no matter how the surrounding
// code was restructured, which is itself suspicious — this writes directly
// to a file so we can tell whether execution genuinely stops there, or
// whether it's specifically console.log's output that isn't reaching the
// journal from this call stack. Remove once the real defect is found.
const DEBUG_LOG_PATH = GLib.build_filenamev([GLib.get_tmp_dir(), 'dynamic-notch-debug.log']);
function debugFileLog(msg) {
    try {
        let existing = '';
        try {
            const [ok, contents] = GLib.file_get_contents(DEBUG_LOG_PATH);
            if (ok)
                existing = new TextDecoder().decode(contents);
        } catch (e) {
            // file doesn't exist yet — fine, start fresh
        }
        GLib.file_set_contents(DEBUG_LOG_PATH, `${existing}${new Date().toISOString()} ${msg}\n`);
    } catch (e) {
        // best-effort only; never let diagnostics break the real feature
    }
}

/**
 * Pill button in the top-bar center box, with a popup menu that shows
 * whatever content the current state provides. The menu opens itself as
 * soon as media/notification content arrives (no hover needed) and closes
 * when the state drops back to idle; clicking the pill while it has
 * content toggles it manually. Idle has nothing to show, so the pill does
 * nothing when clicked in that state.
 */
export class Notch {
    constructor(settings) {
        this._settings = settings;
        this._state = 'idle';
        this._content = null;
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

        this._button = new St.Button({
            style_class: 'dynamic-notch-pill',
            reactive: true,
            can_focus: true,
            track_hover: true,
        });
        Main.panel._centerBox.insert_child_at_index(this._button, 0);

        this._menu = new PopupMenu.PopupMenu(this._button, 0.5, St.Side.TOP);
        this._menu.actor.add_style_class_name('panel-menu');
        Main.uiGroup.add_child(this._menu.actor);
        this._menu.actor.hide();
        Main.panel.menuManager.addMenu(this._menu);

        this._button.connect('clicked', () => {
            if (this._state === 'idle')
                return;
            this._menu.toggle();
        });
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

    /**
     * Renders (or clears) the now-playing card from a MediaSource
     * 'playback-changed' event.
     * @param {string} title
     * @param {string} artist
     * @param {string} artUrl unused placeholder for now; art rendering is a
     *   future enhancement (shortcut: no async texture loading here yet)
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

        this.setState('media', this._buildMediaCard(title, artist, status, positionMs, lengthMs));
    }

    /**
     * Queues a mirrored notification. Shown immediately (6s) if the pill is
     * idle; if media is playing or another notification is already showing,
     * it waits its turn — media is never interrupted (Review Focus item).
     * @param {import('resource:///org/gnome/shell/ui/messageTray.js').Notification} notification
     */
    onNotificationAdded(notification) {
        console.log(`dynamic-notch DEBUG: Notch.onNotificationAdded, title=${notification?.title}, state=${this._state}`);
        debugFileLog(`onNotificationAdded ENTRY title=${notification?.title} state=${this._state}`);

        // Isolated on purpose: three rounds of tracing all cut off exactly
        // at this connect() call with no catchable exception reaching a
        // try/catch around the whole method, and no log after it either.
        // Whatever is actually happening there, tracking a notification's
        // external destruction is a nice-to-have (lets the mirror notice
        // if the source withdraws it) — it must never be able to block the
        // notification from being queued/shown at all, which is the actual
        // feature. Scoping the try/catch tightly to just this one call
        // means a failure here is swallowed and logged, not fatal to the
        // rest of the method.
        debugFileLog('about to try connect(destroy)');
        try {
            const destroyId = notification.connect('destroy',
                () => this._onNotificationExternallyDestroyed(notification));
            this._notificationDestroyIds.set(notification, destroyId);
            console.log('dynamic-notch DEBUG: destroy-tracking connect() succeeded');
            debugFileLog('connect(destroy) succeeded');
        } catch (e) {
            console.error(`dynamic-notch DEBUG: destroy-tracking connect() threw (continuing without it): ${e}\n${e.stack}`);
            debugFileLog(`connect(destroy) threw: ${e}`);
        }

        debugFileLog('past connect(destroy) try/catch, about to push queue');
        this._notificationQueue.push(notification);
        console.log(`dynamic-notch DEBUG: queue pushed, newLen=${this._notificationQueue.length}, state=${this._state}`);
        debugFileLog(`queue pushed, newLen=${this._notificationQueue.length}`);

        if (this._state === 'idle') {
            console.log('dynamic-notch DEBUG: calling _showNextNotification()');
            debugFileLog('calling _showNextNotification()');
            this._showNextNotification();
            console.log('dynamic-notch DEBUG: _showNextNotification() returned');
            debugFileLog('_showNextNotification() returned');
        }
    }

    // The notification's source withdrew/destroyed it (app pulled it, or —
    // since suppress-banners defaults to off — the user dismissed the still
    // visible native GNOME banner for the same shared Notification object).
    // Drop it from wherever it is without touching it further: calling
    // .activate() on it now would hit an already-disposed GObject.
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
        console.log(`dynamic-notch DEBUG: _showNextNotification, queueLen=${this._notificationQueue.length}`);
        this._clearNotificationTimeout();

        if (this._notificationQueue.length === 0) {
            this.setState('idle');
            return;
        }

        let card;
        try {
            card = this._buildNotificationCard(this._notificationQueue[0]);
            console.log('dynamic-notch DEBUG: _buildNotificationCard returned ok');
        } catch (e) {
            console.error(`dynamic-notch DEBUG: _buildNotificationCard threw: ${e}\n${e.stack}`);
            throw e;
        }
        this.setState('notification', card);
        console.log(`dynamic-notch DEBUG: after setState('notification'), menu.isOpen=${this._menu.isOpen}, state=${this._state}`);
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
        const button = new St.Button({
            style_class: 'dynamic-notch-notification-card',
            reactive: true,
            can_focus: true,
            x_expand: true,
        });

        const box = new St.BoxLayout({vertical: false});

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
        button.set_child(box);

        button.connect('clicked', () => {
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
        });

        return button;
    }

    _buildMediaCard(title, artist, status, positionMs, lengthMs) {
        const card = new St.BoxLayout({
            style_class: 'dynamic-notch-media-card',
            vertical: false,
        });

        const art = new St.Icon({
            style_class: 'dynamic-notch-media-art',
            icon_name: 'audio-x-generic-symbolic',
            icon_size: 48,
        });
        card.add_child(art);

        const info = new St.BoxLayout({
            style_class: 'dynamic-notch-media-info',
            vertical: true,
            x_expand: true,
        });
        info.add_child(new St.Label({style_class: 'dynamic-notch-media-title', text: title || 'Unknown'}));
        info.add_child(new St.Label({style_class: 'dynamic-notch-media-artist', text: artist || ''}));

        const progressTrack = new St.Widget({style_class: 'dynamic-notch-media-progress-track'});
        progressTrack.set_width(PROGRESS_BAR_WIDTH);
        const fraction = lengthMs > 0 ? Math.min(Math.max(positionMs / lengthMs, 0), 1) : 0;
        const progressFill = new St.Widget({style_class: 'dynamic-notch-media-progress-fill'});
        progressFill.set_width(Math.round(PROGRESS_BAR_WIDTH * fraction));
        progressTrack.add_child(progressFill);
        info.add_child(progressTrack);

        info.add_child(new St.Label({
            style_class: 'dynamic-notch-media-time',
            text: `${formatTime(positionMs)} / ${formatTime(lengthMs)}`,
        }));

        card.add_child(info);
        card.add_child(this._buildMediaControls(status));

        return card;
    }

    _buildMediaControls(status) {
        const controls = new St.BoxLayout({style_class: 'dynamic-notch-media-controls', vertical: false});

        const previousButton = new St.Button({
            style_class: 'dynamic-notch-media-button',
            child: new St.Icon({icon_name: 'media-skip-backward-symbolic'}),
        });
        previousButton.connect('clicked', () => this._mediaSource?.previous());

        const playPauseButton = new St.Button({
            style_class: 'dynamic-notch-media-button',
            child: new St.Icon({
                icon_name: status === 'Playing' ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic',
            }),
        });
        playPauseButton.connect('clicked', () => this._mediaSource?.playPause());

        const nextButton = new St.Button({
            style_class: 'dynamic-notch-media-button',
            child: new St.Icon({icon_name: 'media-skip-forward-symbolic'}),
        });
        nextButton.connect('clicked', () => this._mediaSource?.next());

        controls.add_child(previousButton);
        controls.add_child(playPauseButton);
        controls.add_child(nextButton);
        return controls;
    }

    /**
     * @param {'idle'|'media'|'notification'} state
     * @param {Clutter.Actor} [content] actor to show in the popup menu;
     *   ignored for 'idle'. The menu takes ownership and destroys it when
     *   replaced or cleared.
     */
    setState(state, content = null) {
        console.log(`dynamic-notch DEBUG: setState(${state}), hasContent=${!!content}, menuIsOpenBefore=${this._menu.isOpen}`);
        // A 'media' (or external 'idle') call always wins and must not
        // leave a stale 6s timer around to later yank the state back to
        // 'notification' out from under it; _showNextNotification() clears
        // and re-sets this itself when it's the one driving the state.
        if (state !== 'notification')
            this._clearNotificationTimeout();

        this._state = state;

        if (this._content) {
            this._content.destroy();
            this._content = null;
        }

        if (state === 'idle') {
            this._menu.close();
            return;
        }

        if (content) {
            this._content = content;
            this._menu.box.add_child(content);
        }

        // Media/notification content appears on its own schedule (a track
        // starts, a notification arrives) — the pill must show it without
        // requiring the user to have the mouse over it already.
        if (!this._menu.isOpen) {
            console.log('dynamic-notch DEBUG: setState calling this._menu.open()');
            this._menu.open();
            console.log(`dynamic-notch DEBUG: after this._menu.open(), isOpen=${this._menu.isOpen}`);
        } else {
            console.log('dynamic-notch DEBUG: setState skipped open(), menu already isOpen');
        }
    }

    destroy() {
        this._clearNotificationTimeout();
        for (const notification of this._notificationQueue)
            this._untrackNotificationDestroy(notification);
        this._notificationQueue = [];
        this._notificationDestroyIds = null;
        this._menu.close();
        Main.panel.menuManager.removeMenu(this._menu);
        this._menu.destroy();
        this._button.destroy();

        this._menu = null;
        this._button = null;
        this._content = null;
        this._settings = null;
        this._mediaSource = null;
    }
}
