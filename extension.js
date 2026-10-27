import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import St from 'gi://St';

import {Island} from './lib/island.js';
import {Notch} from './lib/notch.js';
import {buildQuickSettingsSection} from './lib/quickSettingsProxy.js';
import {
    buildClockLabel, buildCoreStatusGlyphs, buildKeyboardGlyph, buildTrayIndicatorProxy,
    getExtraTrayIndicators,
} from './lib/panelIndicatorProxy.js';
import {ThemeWatcher} from './lib/theme.js';
import {MediaSource} from './lib/mediaSource.js';
import {NotificationMirror} from './lib/notificationMirror.js';

/**
 * Builds the idle row shown on the collapsed pill: clock, core status
 * glyphs (network/volume/etc.), keyboard-layout glyph (if more than one
 * input source is configured), and a small proxy glyph per extra tray
 * indicator (AppIndicators, VPN clients, ...) — proxy-and-bind only, never
 * reparenting the real indicator actors out of their original parent in
 * Main.panel.
 * @returns {St.BoxLayout}
 */
function buildIdleRow() {
    const row = new St.BoxLayout({style_class: 'dynamic-notch-idle-row'});
    row.add_child(buildClockLabel());
    for (const glyph of buildCoreStatusGlyphs())
        row.add_child(glyph);
    const keyboardGlyph = buildKeyboardGlyph();
    if (keyboardGlyph)
        row.add_child(keyboardGlyph);
    for (const indicator of getExtraTrayIndicators())
        row.add_child(buildTrayIndicatorProxy(indicator));
    return row;
}

export default class DynamicNotchExtension extends Extension {
    enable() {
        const settings = this.getSettings();
        this._settings = settings;

        Main.panel.hide();
        this._island = new Island(settings);
        this._island.setQuickSettingsContent(buildQuickSettingsSection());
        this._island.setIdleContent(buildIdleRow());
        this._notch = new Notch(this._island, settings);
        this._themeWatcher = new ThemeWatcher(
            (hex, isDark) => this._island.applyTheme(hex, isDark));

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
            console.error(`dynamic-notch: enable() failed past _syncMedia/_syncNotifications: ${e}\n${e.stack}`);
        }
    }

    disable() {
        for (const id of this._settingsChangedIds)
            this._settings.disconnect(id);
        this._settingsChangedIds = null;

        this._themeWatcher.destroy();
        this._themeWatcher = null;

        this._destroyMedia();
        this._destroyNotifications();

        this._notch.destroy();
        this._notch = null;
        this._island.destroy();
        this._island = null;
        Main.panel.show();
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
        if (enabled && !this._notificationMirror)
            this._createNotifications();
        else if (!enabled && this._notificationMirror)
            this._destroyNotifications();
    }

    _createNotifications() {
        this._notificationMirror = new NotificationMirror(this._settings.get_boolean('suppress-banners'));
        this._notificationAddedId = this._notificationMirror.connect('notification-added',
            (mirror, notification) => {
                GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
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
