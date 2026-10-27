// lib/panelIndicatorProxy.js
import GObject from 'gi://GObject';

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
 * Builds a label showing the live clock, bound one-way to the same
 * GnomeDesktop.WallClock-backed property GNOME's own date menu displays.
 * @returns {St.Label}
 */
export function buildClockLabel() {
    const St = imports.gi.St;

    const label = new St.Label({style_class: 'dynamic-notch-clock-label'});
    _Main.panel.statusArea.dateMenu._clock.bind_property(
        'clock', label, 'text', GObject.BindingFlags.SYNC_CREATE);
    return label;
}

/**
 * Builds read-only glyph proxies for the real always-visible compact status
 * icons (network/volume/brightness/night-light/rfkill/battery/...): the
 * `QuickSettings` indicator's own `this._indicators` box
 * (`panel-status-indicators-box`), holding one `SystemIndicator` per
 * feature, each itself a small container of `St.Icon` children with
 * self-managed visibility. One-way `gicon`/`icon-name`/`visible` bindings
 * per real icon — no click forwarding, these are read-only glyphs.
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
            realIcon.bind_property('gicon', proxy, 'gicon', GObject.BindingFlags.SYNC_CREATE);
            realIcon.bind_property('icon-name', proxy, 'icon-name', GObject.BindingFlags.SYNC_CREATE);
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
        realLabel.bind_property('text', label, 'text', GObject.BindingFlags.SYNC_CREATE);
        realLabel.bind_property('visible', label, 'visible', GObject.BindingFlags.SYNC_CREATE);
        box.add_child(label);
    }
    proxy.set_child(box);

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
export function getExtraTrayIndicators() {
    return Object.entries(_Main.panel.statusArea)
        .filter(([role]) => !isCoreRole(role))
        .map(([, indicator]) => indicator);
}
