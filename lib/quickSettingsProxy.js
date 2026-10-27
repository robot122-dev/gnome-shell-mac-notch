// lib/quickSettingsProxy.js
import GObject from 'gi://GObject';

// St and Main both require the running GNOME Shell process (St needs
// Clutter/Meta typelibs only registered by gnome-shell itself; Main is a
// resource:// ES module that only exists inside it) — neither resolves
// under plain `gjs`. Both are deferred so this file still loads standalone
// for the one pure, testable export (`isSimpleToggle`), per the brief's
// "same split as Task 2" note; `getQuickSettingsItems`/`buildToggleProxy`
// stay untested here and are verified live instead.
//
// St is deferred via the legacy lazy `imports.gi` lookup (a plain property
// access, so merely defining these functions never touches it).
// Main can't use that trick (ui/main.js is itself an ES module, which the
// legacy loader can't execute), so it's loaded via a dynamic import kicked
// off here at module load and cached once it resolves; in a real GNOME
// Shell process that resolves on the next microtask (the module has been
// loaded since shell startup), long before any UI code actually calls
// these functions, so both exports below can stay plain synchronous
// functions.
let _Main = null;
import('resource:///org/gnome/shell/ui/main.js')
    .then(m => (_Main = m))
    .catch(e => console.error('dynamic-notch: failed to load Main:', e));

/**
 * Thin wrapper so callers (and tests) don't reach into Main.panel directly.
 * @returns {Clutter.Actor[]} every QuickSettingsItem actor in the real
 *     quick-settings grid (toggles and sliders alike).
 */
export function getQuickSettingsItems() {
    if (!_Main)
        throw new Error('quickSettingsProxy: Main not yet loaded (resource:// import still pending)');
    return _Main.panel.statusArea.quickSettings.menu._grid.get_children();
}

/**
 * True for a plain QuickToggle (dark style, night light, screenshot,
 * settings, lock, ...): excludes QuickMenuToggle (has its own flyout menu,
 * `has_menu` true) and QuickSlider (has a `.slider`, no `has_menu`).
 * @param {object} item
 * @returns {boolean}
 */
export function isSimpleToggle(item) {
    return !item.has_menu && item.slider === undefined;
}

/**
 * Builds a custom-styled St.Button that proxies a real simple QuickToggle:
 * forwards activation to it and mirrors its visual state one-way. Never
 * sets `proxy.checked` itself — that property is driven entirely by the
 * `bind_property` below, so the displayed state can never desync from the
 * real toggle no matter how many clicks get forwarded.
 * @param {St.Button} realItem the real QuickToggle from getQuickSettingsItems()
 * @returns {St.Button}
 */
export function buildToggleProxy(realItem) {
    const St = imports.gi.St;

    const proxy = new St.Button({
        style_class: 'dynamic-notch-qs-tile',
        toggle_mode: true,
        can_focus: true,
        reactive: true,
        track_hover: true,
    });

    const icon = new St.Icon({style_class: 'dynamic-notch-qs-tile-icon'});
    const label = new St.Label({style_class: 'dynamic-notch-qs-tile-label'});
    const box = new St.BoxLayout({style_class: 'dynamic-notch-qs-tile-box'});
    box.add_child(icon);
    box.add_child(label);
    proxy.set_child(box);

    // One-way mirrors: real item -> proxy, never the reverse.
    realItem.bind_property('checked', proxy, 'checked', GObject.BindingFlags.SYNC_CREATE);
    realItem.bind_property('title', label, 'text', GObject.BindingFlags.SYNC_CREATE);
    if ('gicon' in realItem)
        realItem.bind_property('gicon', icon, 'gicon', GObject.BindingFlags.SYNC_CREATE);
    if ('iconName' in realItem)
        realItem.bind_property('icon-name', icon, 'icon-name', GObject.BindingFlags.SYNC_CREATE);

    // Styling hook for the theme-accent background (mirrors GNOME's own
    // `.quick-toggle:checked` rule); driven by the bound `checked` above,
    // never set directly.
    proxy.connect('notify::checked', () => {
        proxy.set_style_class_name(proxy.checked
            ? 'dynamic-notch-qs-tile dynamic-notch-qs-tile-on'
            : 'dynamic-notch-qs-tile');
    });

    // Forward activation only; never run the real toggle's logic ourselves.
    // St.Button's 'clicked' signal requires its button-index argument on
    // every emit (GObject signals can't omit declared parameters).
    proxy.connect('clicked', (_actor, button) => realItem.emit('clicked', button));

    return proxy;
}
