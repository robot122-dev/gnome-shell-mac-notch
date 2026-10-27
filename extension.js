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
    'status-glyphs': () => buildCoreStatusGlyphs(),
    'keyboard': () => {
        const glyph = buildKeyboardGlyph();
        return glyph ? [glyph] : [];
    },
    'tray': () => getExtraTrayIndicators().map(indicator => buildTrayIndicatorProxy(indicator)),
};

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

        this._island = new Island(settings);
        // Constructed before the first buildQuickSettingsSection(): its
        // constructor synchronously pushes the real color-scheme/accent
        // into applyTheme() -> setThemeIsDark()/setQsAccentRgb(), which the
        // QS tiles/sliders read once at build time and never live-retheme.
        // Built any later, a fresh light-mode enable() would bake in the
        // module's stale dark default.
        this._themeWatcher = new ThemeWatcher(
            (hex, isDark) => this._island.applyTheme(hex, isDark));
        this._island.setQuickSettingsContent(buildQuickSettingsSection(() => this._island.close()));
        // The real Quick Settings grid populates asynchronously (its own
        // constructor's _setupIndicators().catch(...)); if enable() runs
        // before that finishes (plausible right after a Shell restart),
        // the snapshot above is near-empty. One-time catch-up: rebuild
        // once more after the grid's first 'child-added' after enable(),
        // then disconnect — not full live reconciliation, which stays out
        // of scope.
        // shortcut: the rebuild is deferred one idle tick (GLib.idle_add)
        // rather than done inline in the signal handler, because
        // _setupIndicators() adds all of its items synchronously, in one
        // burst, right after its own awaits resolve — reacting inline to
        // the FIRST 'child-added' would re-snapshot mid-burst (confirmed
        // live, see task report) and still miss most items. Deferring to
        // idle lets that whole burst finish first.
        const qsGrid = Main.panel.statusArea.quickSettings.menu._grid;
        this._qsGridCatchupId = qsGrid.connect('child-added', () => {
            qsGrid.disconnect(this._qsGridCatchupId);
            this._qsGridCatchupId = null;
            this._qsGridCatchupIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._qsGridCatchupIdleId = null;
                this._island.setQuickSettingsContent(buildQuickSettingsSection(() => this._island.close()));
                return GLib.SOURCE_REMOVE;
            });
        });
        this._island.setIdleContent(buildIdleRow(settings));
        this._notch = new Notch(this._island, settings);
        this._mediaSource = null;
        this._mediaChangedId = null;
        this._notificationMirror = null;
        this._notificationAddedId = null;

        this._settingsChangedIds = [
            settings.connect('changed::media-enabled', () => this._syncMedia()),
            settings.connect('changed::notifications-enabled', () => this._syncNotifications()),
            settings.connect('changed::suppress-banners', () =>
                this._notificationMirror?.setSuppressBanners(settings.get_boolean('suppress-banners'))),
            settings.connect('changed::module-order', () => this._island.setIdleContent(buildIdleRow(settings))),
            settings.connect('changed::hidden-modules', () => this._island.setIdleContent(buildIdleRow(settings))),
        ];

        try {
            this._syncMedia();
            this._syncNotifications();
        } catch (e) {
            console.error(`dynamic-notch: enable() failed past _syncMedia/_syncNotifications: ${e}\n${e.stack}`);
        }

        // Hidden last, only once every constructor/builder call above that
        // can throw has already succeeded (Finding C2) -- any of them
        // throwing with this first, as it used to be, would leave the user
        // with no panel and a half-enabled extension, and GNOME Shell will
        // likely mark the extension errored without ever calling disable()
        // to restore it.
        Main.panel.hide();
    }

    disable() {
        for (const id of this._settingsChangedIds)
            this._settings.disconnect(id);
        this._settingsChangedIds = null;

        // Restores the real Quick Settings internals C1's menu-toggle fix
        // may have touched (Main.panel.statusArea.quickSettings.menu's own
        // actor/_boxPointer visibility), regardless of whether a flyout was
        // left open -- must run before this._island is destroyed below,
        // since quickSettingsProxy.js reaches the real menu through Main
        // directly, not through the (about to be nulled) island/proxies.
        resetMenuToggleAncestor();

        // Catch-up listener is on a real Shell object, not our own actor —
        // it doesn't auto-disconnect on our destruction. Only still set if
        // the one-time rebuild never fired before disable().
        if (this._qsGridCatchupId) {
            Main.panel.statusArea.quickSettings.menu._grid.disconnect(this._qsGridCatchupId);
            this._qsGridCatchupId = null;
        }
        if (this._qsGridCatchupIdleId) {
            GLib.Source.remove(this._qsGridCatchupIdleId);
            this._qsGridCatchupIdleId = null;
        }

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
