// lib/panelIndicatorProxy.js
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import {bindMappedIcon, ourGicon} from './icons.js';

// Same deferred-Main pattern as lib/quickSettingsProxy.js: St/Clutter are
// lazy-looked-up via `imports.gi` (only touched inside the builder
// functions), Main is a resource:// ES module loaded via a dynamic import
// kicked off here so the one pure/testable export (`isCoreRole`) still loads
// standalone under plain `gjs`.
let _Main = null;
import('resource:///org/gnome/shell/ui/main.js')
    .then(m => (_Main = m))
    .catch(e => console.error('dynamic-notch: failed to load Main:', e));

/**
 * Panel indicator roles that already get their own dedicated idle-row
 * treatment (clock, quick settings, keyboard layout, activities/app menu
 * aren't shown in our idle row at all). Anything else in
 * `Main.panel.statusArea` is "extra" — a tray icon (AppIndicator, VPN
 * client, etc.) that should still get a small glyph.
 * @type {string[]}
 */
export const CORE_ROLES = ['quickSettings', 'dateMenu', 'keyboard', 'activities', 'appMenu'];

/**
 * @param {string} role a Main.panel.statusArea key
 * @returns {boolean}
 */
export function isCoreRole(role) {
    return CORE_ROLES.includes(role);
}

/**
 * Builds a label showing the live clock, tied to the same real
 * GnomeDesktop.WallClock-backed `notify::clock` tick GNOME's own date menu
 * uses, but reformatted compactly (numeric day.month, abbreviated weekday,
 * no spelled-out month name) rather than passing GNOME's own pre-rendered
 * string straight through. `bind_property_full` (not a raw `connect()`) so
 * teardown stays automatic, same as every other binding in this project —
 * it's just the transform step that's custom, the live-update plumbing
 * still belongs to the real clock. Time format (12h/24h) is read from
 * `org.gnome.desktop.interface`'s `clock-format` on every tick, so it
 * follows the user's own setting without a separate watched signal.
 * @returns {St.Label}
 */
export function buildClockLabel({timeOnly = false} = {}) {
    const St = imports.gi.St;
    const interfaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});

    const label = new St.Label({style_class: 'dynamic-notch-clock-label'});
    _Main.panel.statusArea.dateMenu._clock.bind_property_full('clock', label, 'text',
        GObject.BindingFlags.SYNC_CREATE,
        () => {
            const timeFormat = interfaceSettings.get_string('clock-format') === '12h'
                ? '%I:%M %p' : '%H:%M';
            const format = timeOnly ? timeFormat : `%a %d.%m  ${timeFormat}`;
            return [true, GLib.DateTime.new_now_local().format(format)];
        }, null);
    return label;
}

/**
 * Builds read-only glyph proxies for the real always-visible compact status
 * icons (network/volume/brightness/night-light/rfkill/battery/...): the
 * `QuickSettings` indicator's own `this._indicators` box
 * (`panel-status-indicators-box`), holding one `SystemIndicator` per
 * feature, each itself a small container of `St.Icon` children with
 * self-managed visibility. One-way icon (our glyph via lib/icons.js, the
 * real one when unmapped) and `visible` bindings per real icon — no click forwarding, these are read-only glyphs.
 * @returns {St.Icon[]}
 */
export function buildCoreStatusGlyphs() {
    const St = imports.gi.St;

    const glyphs = [];
    const indicatorsBox = _Main.panel.statusArea.quickSettings._indicators;
    for (const indicator of indicatorsBox.get_children()) {
        for (const realIcon of indicator.get_children()) {
            if (!(realIcon instanceof St.Icon))
                continue;
            const proxy = new St.Icon({style_class: 'dynamic-notch-status-glyph'});
            bindMappedIcon(realIcon, proxy);
            realIcon.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);
            glyphs.push(proxy);
        }
    }
    return glyphs;
}

/**
 * Builds a small glyph proxying the real keyboard-layout indicator
 * (`InputSourceIndicator`), or `null` when it doesn't exist (only one
 * input source configured). Like a `SystemIndicator`, its real
 * `_container` holds one `St.Label` per configured input source with
 * self-managed visibility (only the active one is visible) — proxied the
 * same one-way way as `buildCoreStatusGlyphs`' icons, just with `text`
 * instead of `gicon`/`icon-name`. Clicking it opens the real `.menu`.
 * @returns {St.Widget|null}
 */
export function buildKeyboardGlyph() {
    const St = imports.gi.St;
    const keyboard = _Main.panel.statusArea.keyboard;
    if (!keyboard)
        return null;

    const proxy = new St.Button({
        style_class: 'dynamic-notch-keyboard-glyph',
        can_focus: true,
        reactive: true,
        track_hover: true,
    });
    const box = new St.BoxLayout({style_class: 'dynamic-notch-keyboard-glyph-box'});
    for (const realLabel of keyboard._container.get_children()) {
        const label = new St.Label({style_class: 'dynamic-notch-keyboard-glyph-label'});
        // Uppercase like the mockup's badge (St has no text-transform).
        realLabel.bind_property_full('text', label, 'text', GObject.BindingFlags.SYNC_CREATE,
            (_binding, text) => [true, text?.toUpperCase() ?? ''], null);
        realLabel.bind_property('visible', label, 'visible', GObject.BindingFlags.SYNC_CREATE);
        box.add_child(label);
    }
    proxy.set_child(box);
    // GNOME hides the real indicator with a single input source; an empty
    // badge would still take a spacing slot in the idle row.
    keyboard.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);

    proxy.connect('clicked', () => {
        if (keyboard.menu.isOpen) {
            keyboard.menu.close();
            return;
        }
        keyboard.menu.open();
        const [x, y] = proxy.get_transformed_position();
        const width = proxy.get_width();
        const height = proxy.get_height();
        const [menuWidth] = keyboard.menu.actor.get_size();
        keyboard.menu.actor.set_position(
            Math.round(x + width / 2 - menuWidth / 2),
            y + height);
    });

    return proxy;
}

/**
 * @returns {Clutter.Actor[]} every Main.panel.statusArea entry that isn't a
 *     core role (tray icons: AppIndicators, VPN clients, etc.)
 */
export function getExtraTrayIndicators(excludedRoles = []) {
    return Object.entries(_Main.panel.statusArea)
        .filter(([role]) => !isCoreRole(role) && !excludedRoles.includes(role))
        .map(([, indicator]) => indicator);
}

/** Mirrors the usage values that TopHat already calculates for GNOME. */
export function buildTopHatUsage(translate) {
    const monitors = _Main.panel.statusArea.TopHat?.monitors;
    if (!Array.isArray(monitors))
        return null;

    const St = imports.gi.St;
    const card = new St.BoxLayout({style_class: 'dynamic-notch-system-card', x_expand: true});
    const metrics = [
        ['menuCpuUsage', translate('CPU')],
        ['menuMemUsage', translate('Memory')],
    ];
    for (const [property, title] of metrics) {
        const monitor = monitors.find(item => item.visible && item[property] instanceof St.Label);
        if (!monitor)
            continue;
        const metric = new St.BoxLayout({style_class: 'dynamic-notch-metric', x_expand: true});
        metric.add_child(new St.Label({style_class: 'dynamic-notch-metric-label', text: title, x_expand: true}));
        const value = new St.Label({style_class: 'dynamic-notch-metric-value'});
        monitor[property].bind_property('text', value, 'text', GObject.BindingFlags.SYNC_CREATE);
        metric.add_child(value);
        card.add_child(metric);
    }

    if (card.get_n_children() > 0)
        return card;
    card.destroy();
    return null;
}

/**
 * Depth-first search for the first St.Icon among realActor's descendants.
 * Arbitrary third-party indicators (AppIndicators, a11y indicators, ...)
 * have unknown internal shape, so this doesn't assume a fixed depth.
 * @param {Clutter.Actor} realActor
 * @returns {St.Icon|null}
 */
function findFirstIcon(realActor) {
    const St = imports.gi.St;
    if (realActor instanceof St.Icon)
        return realActor;
    if (typeof realActor.get_children !== 'function')
        return null;
    for (const child of realActor.get_children()) {
        const found = findFirstIcon(child);
        if (found)
            return found;
    }
    return null;
}

/**
 * Builds a small St.Button proxying an arbitrary extra tray indicator.
 * Never reparents the real indicator actor — only reads from it: `visible`
 * is mirrored one-way, and the first St.Icon found among its descendants
 * (if any — a third-party indicator's shape isn't guaranteed) has its
 * `gicon`/`icon-name` mirrored one-way too; falls back to a generic icon,
 * still clickable, if none is found. Most `Main.panel.statusArea` entries
 * are `PanelMenu.Button`-based and have a real `.menu` — when the real
 * indicator has one, clicking opens it, repositioned under the proxy the
 * same way buildKeyboardGlyph/Task 6's buildMenuToggleProxy do. Some real
 * indicators (confirmed live: GNOME's own ScreenRecordingIndicator/
 * ScreenSharingIndicator) are plain non-interactive status icons with no
 * menu at all — the proxy is then just a read-only glyph, same spirit as
 * buildCoreStatusGlyphs.
 * @param {Clutter.Actor} realIndicator a Main.panel.statusArea entry
 * @returns {St.Button}
 */
export function buildTrayIndicatorProxy(realIndicator) {
    const St = imports.gi.St;

    const proxy = new St.Button({
        style_class: 'dynamic-notch-tray-glyph',
        can_focus: true,
        reactive: true,
        track_hover: true,
    });
    // Not `.dynamic-notch-status-glyph`: its forced symbolic style would turn a
    // colour tray icon whose theme also ships a -symbolic variant monochrome.
    const icon = new St.Icon({
        style_class: 'dynamic-notch-tray-icon',
        gicon: ourGicon('app'),
    });
    proxy.set_child(icon);

    realIndicator.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);
    realIndicator.bind_property('accessible-name', proxy, 'accessible-name', GObject.BindingFlags.SYNC_CREATE);
    const realIcon = findFirstIcon(realIndicator);
    if (realIcon)
        bindMappedIcon(realIcon, icon);

    if (realIndicator.menu) {
        proxy.connect('clicked', () => {
            if (realIndicator.menu.isOpen) {
                realIndicator.menu.close();
                return;
            }
            realIndicator.menu.open();
            const [x, y] = proxy.get_transformed_position();
            const width = proxy.get_width();
            const height = proxy.get_height();
            const [menuWidth] = realIndicator.menu.actor.get_size();
            realIndicator.menu.actor.set_position(
                Math.round(x + width / 2 - menuWidth / 2),
                y + height);
        });
    }

    return proxy;
}
