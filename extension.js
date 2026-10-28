import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import St from 'gi://St';

import {Island} from './lib/island.js';
import {Notch} from './lib/notch.js';
import {buildQuickSettingsSection, resetMenuToggleAncestor} from './lib/quickSettingsProxy.js';
import {
    buildClockLabel, buildCoreStatusGlyphs, buildKeyboardGlyph, buildTrayIndicatorProxy,
    getExtraTrayIndicators,
} from './lib/panelIndicatorProxy.js';
import {ThemeWatcher} from './lib/theme.js';
import {MediaSource} from './lib/mediaSource.js';
import {NotificationMirror} from './lib/notificationMirror.js';
import {DEFAULT_MODULE_ORDER, mergeModuleOrder} from './lib/moduleLayout.js';

/**
 * Id -> list-of-actors builder for each idle-row module. 'status-glyphs' and
 * 'tray' each return several actors (buildCoreStatusGlyphs() is already one
 * flat bundle covering every status indicator, Task 7; the tray group is
 * one proxy per getExtraTrayIndicators() entry) — 'clock'/'keyboard' are
 * wrapped in a single-element array for a uniform shape. 'keyboard' returns
 * none when buildKeyboardGlyph() is null (only one input source configured).
 * @type {Object<string, () => Clutter.Actor[]>}
 */
const MODULE_BUILDERS = {
    'clock': () => [buildClockLabel()],
    'status-glyphs': () => [_cluster(buildCoreStatusGlyphs())],
    'keyboard': () => {
        const glyph = buildKeyboardGlyph();
        return glyph ? [glyph] : [];
    },
    'tray': () => {
        const proxies = getExtraTrayIndicators().map(indicator => buildTrayIndicatorProxy(indicator));
        return proxies.length ? [_cluster(proxies, 'dynamic-notch-tray-cluster')] : [];
    },
};

// Groups glyphs as the mockup does (tighter spacing inside a group than
// between the idle row's groups).
function _cluster(actors, styleClass = 'dynamic-notch-status-cluster') {
    const box = new St.BoxLayout({style_class: styleClass, y_align: Clutter.ActorAlign.CENTER});
    // Hidden while every glyph in it is, so it takes no spacing slot either.
    const sync = () => (box.visible = actors.some(actor => actor.visible));
    for (const actor of actors) {
        box.add_child(actor);
        actor.connect('notify::visible', sync);
    }
    sync();
    return box;
}

/**
 * Builds the idle row shown on the collapsed pill, in the user-configured
 * order (`module-order`, reconciled against DEFAULT_MODULE_ORDER via
 * mergeModuleOrder so a new module always shows up even against an old/short
 * saved array) and skipping modules the user hid (`hidden-modules`). Any
 * module id with no builder in MODULE_BUILDERS is skipped defensively, same
 * spirit as the keyboard-glyph null-skip case.
 * @param {Gio.Settings} settings
 * @returns {St.BoxLayout}
 */
function buildIdleRow(settings) {
    const row = new St.BoxLayout({style_class: 'dynamic-notch-idle-row'});
    const order = mergeModuleOrder(settings.get_strv('module-order'), DEFAULT_MODULE_ORDER);
    const hidden = settings.get_strv('hidden-modules');
    for (const id of order) {
        if (hidden.includes(id))
            continue;
        const builder = MODULE_BUILDERS[id];
        if (!builder)
            continue;
        for (const actor of builder())
            row.add_child(actor);
    }
    return row;
}

export default class DynamicNotchExtension extends Extension {
    enable() {
        const settings = this.getSettings();
        this._settings = settings;
        this._settingsChangedIds = [];
        this._qsRebuildIdleId = 0;
        this._themeWatcher = null;
        this._notch = null;
        this._mediaSource = null;
        this._mediaChangedId = null;
        this._notificationMirror = null;
        this._notificationAddedId = null;
        this._notificationIdleIds = new Set();

        this._island = new Island(settings);
        // Anything below throwing would abort enable() without GNOME ever
        // calling disable(): undo what was built so far, then rethrow.
        try {
            // Before the first build: its constructor synchronously pushes the
            // real accent into applyTheme(), which the "on" tile style reads.
            this._themeWatcher = new ThemeWatcher(
                (hex, isDark) => this._island.applyTheme(hex, isDark));
            this._island.setQuickSettingsContent(this._buildQuickSettings());
            this._island.setIdleContent(buildIdleRow(settings));
            this._notch = new Notch(this._island, settings);

            this._settingsChangedIds = [
                settings.connect('changed::media-enabled', () => this._syncMedia()),
                settings.connect('changed::notifications-enabled', () => this._syncNotifications()),
                settings.connect('changed::suppress-banners', () =>
                    this._notificationMirror?.setSuppressBanners(settings.get_boolean('suppress-banners'))),
                settings.connect('changed::module-order', () => this._island.setIdleContent(buildIdleRow(settings))),
                settings.connect('changed::hidden-modules', () => this._island.setIdleContent(buildIdleRow(settings))),
            ];
        } catch (e) {
            this._teardown();
            throw e;
        }

        try {
            this._syncMedia();
            this._syncNotifications();
        } catch (e) {
            console.error(`dynamic-notch: enable() failed past _syncMedia/_syncNotifications: ${e}\n${e.stack}`);
        }

        // Hidden last, only once every constructor/builder call above that
        // can throw has already succeeded (Finding C2) -- any of them
        // throwing with this first, as it used to be, would leave the user
        // with no panel and a half-enabled extension.
        Main.panel.hide();
    }

    disable() {
        this._teardown();
    }

    _teardown() {
        for (const id of this._settingsChangedIds)
            this._settings.disconnect(id);
        this._settingsChangedIds = [];

        // Restores the real Quick Settings internals the menu-toggle flyouts
        // may have touched; must run while the real menu is still reachable
        // and before our proxies are destroyed below.
        resetMenuToggleAncestor();

        if (this._qsRebuildIdleId) {
            GLib.Source.remove(this._qsRebuildIdleId);
            this._qsRebuildIdleId = 0;
        }

        this._themeWatcher?.destroy();
        this._themeWatcher = null;

        if (this._notch) {
            this._destroyMedia();
            this._destroyNotifications();
            this._notch.destroy();
            this._notch = null;
        }
        // Destroying the island destroys the QS section, which disconnects its
        // notify::visible / grid listeners on the real objects.
        this._island.destroy();
        this._island = null;
        Main.panel.show();
        this._settings = null;
    }

    _buildQuickSettings() {
        return buildQuickSettingsSection(
            () => this._island.close(),
            () => this._scheduleQuickSettingsRebuild());
    }

    // GNOME fills the QS grid and flips its items' `visible` asynchronously
    // (NM, Bluetooth, mixer, power-profiles...), often in bursts: coalesce into
    // one rebuild on the next idle. A rebuild only reconnects listeners, never
    // changes a real item, so it can't retrigger itself.
    _scheduleQuickSettingsRebuild() {
        if (this._qsRebuildIdleId)
            return;
        this._qsRebuildIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._qsRebuildIdleId = 0;
            this._island?.setQuickSettingsContent(this._buildQuickSettings());
            return GLib.SOURCE_REMOVE;
        });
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
                const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    this._notificationIdleIds.delete(id);
                    this._notch.onNotificationAdded(notification);
                    return GLib.SOURCE_REMOVE;
                });
                this._notificationIdleIds.add(id);
            });
    }

    _destroyNotifications() {
        if (!this._notificationMirror)
            return;
        for (const id of this._notificationIdleIds)
            GLib.Source.remove(id);
        this._notificationIdleIds.clear();
        this._notificationMirror.disconnect(this._notificationAddedId);
        this._notificationMirror.destroy();
        this._notificationMirror = null;
        this._notificationAddedId = null;
        this._notch.clearNotifications();
    }
}
