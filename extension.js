import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Notch} from './lib/notch.js';
import {MediaSource} from './lib/mediaSource.js';
import {NotificationMirror} from './lib/notificationMirror.js';

export default class DynamicNotchExtension extends Extension {
    enable() {
        console.log('dynamic-notch DEBUG: enable() start');
        const settings = this.getSettings();
        this._settings = settings;
        this._notch = new Notch(settings);

        this._mediaSource = null;
        this._mediaChangedId = null;
        this._notificationMirror = null;
        this._notificationAddedId = null;

        this._settingsChangedIds = [
            settings.connect('changed::media-enabled', () => this._syncMedia()),
            settings.connect('changed::notifications-enabled', () => this._syncNotifications()),
            settings.connect('changed::suppress-banners', () =>
                this._notificationMirror?.setSuppressBanners(settings.get_boolean('suppress-banners'))),
        ];

        try {
            this._syncMedia();
            this._syncNotifications();
        } catch (e) {
            console.error(`dynamic-notch DEBUG: enable() threw past _syncMedia/_syncNotifications: ${e}\n${e.stack}`);
        }
        console.log('dynamic-notch DEBUG: enable() end');
    }

    disable() {
        for (const id of this._settingsChangedIds)
            this._settings.disconnect(id);
        this._settingsChangedIds = null;

        this._destroyMedia();
        this._destroyNotifications();

        this._notch.destroy();
        this._notch = null;
        this._settings = null;
    }

    _syncMedia() {
        const enabled = this._settings.get_boolean('media-enabled');
        if (enabled && !this._mediaSource)
            this._createMedia();
        else if (!enabled && this._mediaSource)
            this._destroyMedia();
    }

    _createMedia() {
        this._mediaSource = new MediaSource();
        this._notch.setMediaSource(this._mediaSource);
        this._mediaChangedId = this._mediaSource.connect('playback-changed',
            (source, title, artist, artUrl, status, positionMs, lengthMs) =>
                this._notch.onMediaChanged(title, artist, artUrl, status, positionMs, lengthMs));
    }

    _destroyMedia() {
        if (!this._mediaSource)
            return;
        this._mediaSource.disconnect(this._mediaChangedId);
        this._mediaSource.destroy();
        this._mediaSource = null;
        this._mediaChangedId = null;
        this._notch.setMediaSource(null);
        // Revert off the media card (or resume a notification queued
        // behind it) rather than leaving a dead card with no-op buttons.
        this._notch.onMediaChanged('', '', '', 'Stopped', 0, 0);
    }

    _syncNotifications() {
        const enabled = this._settings.get_boolean('notifications-enabled');
        console.log(`dynamic-notch DEBUG: _syncNotifications, enabled=${enabled}, hasMirror=${!!this._notificationMirror}`);
        if (enabled && !this._notificationMirror)
            this._createNotifications();
        else if (!enabled && this._notificationMirror)
            this._destroyNotifications();
    }

    _createNotifications() {
        console.log('dynamic-notch DEBUG: _createNotifications start');
        this._notificationMirror = new NotificationMirror(this._settings.get_boolean('suppress-banners'));
        // Six straight diagnostic rounds showed Notch.onNotificationAdded()
        // halting entirely when called synchronously from within this
        // signal handler (itself nested inside the notification Source's
        // own 'notification-added' GObject signal) — not something inside
        // onNotificationAdded() itself, since even its very first
        // statement after logging never ran, deferral-scheduling call
        // included. Deferring the *entire* call via GLib.idle_add() here,
        // one level up, runs it on a fresh call stack outside that chain.
        this._notificationAddedId = this._notificationMirror.connect('notification-added',
            (mirror, notification) => {
                console.log(`dynamic-notch DEBUG: scheduling idle_add for onNotificationAdded, title=${notification?.title}`);
                GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    console.log(`dynamic-notch DEBUG: idle_add callback running, calling onNotificationAdded, title=${notification?.title}`);
                    this._notch.onNotificationAdded(notification);
                    return GLib.SOURCE_REMOVE;
                });
            });
    }

    _destroyNotifications() {
        if (!this._notificationMirror)
            return;
        this._notificationMirror.disconnect(this._notificationAddedId);
        this._notificationMirror.destroy();
        this._notificationMirror = null;
        this._notificationAddedId = null;
        this._notch.clearNotifications();
    }
}
