// lib/quickSettingsProxy.js
import GObject from 'gi://GObject';

// St, Clutter and Main all require the running GNOME Shell process (St/
// Clutter need typelibs only registered by gnome-shell itself; Main is a
// resource:// ES module that only exists inside it) — none resolve under
// plain `gjs`. All are deferred so this file still loads standalone for the
// one pure, testable export (`classifyItem`), per the brief's "same split
// as Task 2" note; the builder functions and `getQuickSettingsItems` stay
// untested here and are verified live instead.
//
// St/Clutter are deferred via the legacy lazy `imports.gi` lookup (a plain
// property access, so merely defining these functions never touches it).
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
 * Routes a Quick Settings grid child to the builder that can proxy it.
 * Supersedes Task 5's `isSimpleToggle`: same two structural checks
 * (`has_menu`, `slider`), just returning which of the three kinds instead
 * of a toggle-only boolean. `slider` is checked first: real QuickSlider
 * items (volume, brightness, ...) in some GNOME builds also carry their
 * own secondary flyout (`has_menu: true`, e.g. a per-app output-device
 * picker) alongside their `.slider` — checking `has_menu` first would
 * permanently misroute every real slider to `'menu-toggle'` and leave the
 * slider row silently empty. That secondary flyout becomes unreachable
 * through our UI once classified `'slider'` — accepted trade-off,
 * `buildSliderProxy` was never meant to open a menu.
 * @param {object} item
 * @returns {'toggle'|'slider'|'menu-toggle'}
 */
export function classifyItem(item) {
    if (item.slider !== undefined)
        return 'slider';
    if (item.has_menu)
        return 'menu-toggle';
    return 'toggle';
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

// Width of the slider proxy's track, matching lib/notch.js's
// PROGRESS_BAR_WIDTH scale (same manual-width-on-change pattern).
const QS_SLIDER_TRACK_WIDTH = 160;

/**
 * Builds a custom-styled slider that proxies a real QuickSlider (volume,
 * brightness, ...): a track/fill pair in the same manual-width-on-change
 * style as lib/notch.js's media progress bar. The fill mirrors
 * `realItem.slider.value` one-way via a `notify::value` listener; the
 * proxy's own click/drag handler only ever writes `realItem.slider.value`
 * directly, never the fill width itself, so the fill can't desync from the
 * real slider no matter how it got dragged.
 * @param {St.Widget} realItem the real QuickSlider from getQuickSettingsItems()
 * @returns {St.Widget}
 */
export function buildSliderProxy(realItem) {
    const St = imports.gi.St;
    const Clutter = imports.gi.Clutter;

    const proxy = new St.BoxLayout({style_class: 'dynamic-notch-qs-slider'});

    const icon = new St.Icon({style_class: 'dynamic-notch-qs-tile-icon'});
    if ('gicon' in realItem)
        realItem.bind_property('gicon', icon, 'gicon', GObject.BindingFlags.SYNC_CREATE);
    if ('iconName' in realItem)
        realItem.bind_property('icon-name', icon, 'icon-name', GObject.BindingFlags.SYNC_CREATE);
    proxy.add_child(icon);

    const track = new St.Widget({
        style_class: 'dynamic-notch-media-progress-track',
        reactive: true,
        track_hover: true,
    });
    track.set_width(QS_SLIDER_TRACK_WIDTH);
    const fill = new St.Widget({style_class: 'dynamic-notch-media-progress-fill'});
    track.add_child(fill);
    proxy.add_child(track);

    // One-way mirror: real slider value -> fill width, never the reverse.
    const syncFill = () => fill.set_width(Math.round(QS_SLIDER_TRACK_WIDTH * realItem.slider.value));
    syncFill();
    realItem.slider.connect('notify::value', syncFill);

    // Click/drag -> real slider value only; `syncFill` above (triggered by
    // the real slider's own `notify::value`) is the only thing that ever
    // resizes `fill`.
    const setFromEventX = eventX => {
        const [trackX] = track.get_transformed_position();
        realItem.slider.value = Math.min(Math.max((eventX - trackX) / QS_SLIDER_TRACK_WIDTH, 0), 1);
    };
    track.connect('button-press-event', (_actor, event) => {
        setFromEventX(event.get_coords()[0]);
        return Clutter.EVENT_STOP;
    });
    // Clutter keeps delivering motion-events to the actor that got the
    // button-press (implicit grab) until button-release, so this only
    // drags while the button is actually held — gate on the button mask
    // anyway since 'motion-event' also fires on plain hover.
    track.connect('motion-event', (_actor, event) => {
        if (event.get_state() & Clutter.ModifierType.BUTTON1_MASK)
            setFromEventX(event.get_coords()[0]);
        return Clutter.EVENT_STOP;
    });

    return proxy;
}

/**
 * Builds a "hero"-style tile that proxies a real QuickMenuToggle (network,
 * VPN, power profile, ...): shows title/subtitle bound one-way like
 * `buildToggleProxy`, but clicking it opens the **real** `realItem.menu`
 * (repositioned under the clicked tile) instead of rebuilding that flyout's
 * contents — reuses the native picker UI rather than re-implementing it.
 * @param {St.Button} realItem the real QuickMenuToggle from getQuickSettingsItems()
 * @returns {St.Button}
 */
export function buildMenuToggleProxy(realItem) {
    const St = imports.gi.St;

    const proxy = new St.Button({
        style_class: 'dynamic-notch-qs-tile',
        can_focus: true,
        reactive: true,
        track_hover: true,
    });

    const icon = new St.Icon({style_class: 'dynamic-notch-qs-tile-icon'});
    const title = new St.Label({style_class: 'dynamic-notch-qs-tile-label'});
    const subtitle = new St.Label({style_class: 'dynamic-notch-qs-tile-subtitle'});
    const text = new St.BoxLayout({style_class: 'dynamic-notch-qs-tile-text', vertical: true});
    text.add_child(title);
    text.add_child(subtitle);
    const box = new St.BoxLayout({style_class: 'dynamic-notch-qs-tile-box'});
    box.add_child(icon);
    box.add_child(text);
    proxy.set_child(box);

    // One-way mirrors: real item -> proxy, never the reverse.
    realItem.bind_property('title', title, 'text', GObject.BindingFlags.SYNC_CREATE);
    if ('subtitle' in realItem)
        realItem.bind_property('subtitle', subtitle, 'text', GObject.BindingFlags.SYNC_CREATE);
    if ('gicon' in realItem)
        realItem.bind_property('gicon', icon, 'gicon', GObject.BindingFlags.SYNC_CREATE);
    if ('iconName' in realItem)
        realItem.bind_property('icon-name', icon, 'icon-name', GObject.BindingFlags.SYNC_CREATE);

    // Open the real flyout rather than rebuilding it; reposition it under
    // this proxy tile the same way lib/notch.js falls back to repositioning
    // its own popup (BoxPointer can't anchor correctly to a source actor
    // that isn't the one the menu was originally built for).
    proxy.connect('clicked', () => {
        if (realItem.menu.isOpen) {
            realItem.menu.close();
            return;
        }
        realItem.menu.open();
        const [x, y] = proxy.get_transformed_position();
        const width = proxy.get_width();
        const height = proxy.get_height();
        const [menuWidth] = realItem.menu.actor.get_size();
        realItem.menu.actor.set_position(
            Math.round(x + width / 2 - menuWidth / 2),
            y + height);
    });

    return proxy;
}

/**
 * Assembles the whole Quick Settings section: icon-row of simple toggles,
 * a hero tile for the first menu-toggle (network/wired, typically), a
 * slider row, and any remaining menu-toggles as smaller tiles below it.
 * Built once from the real grid's current children — known limitation:
 * does not react if the real grid's children change later (e.g. a VPN
 * connection appearing mid-session); a future pass can add live
 * reconciliation if that turns out to matter.
 * @returns {St.Widget}
 */
export function buildQuickSettingsSection() {
    const St = imports.gi.St;

    const section = new St.BoxLayout({style_class: 'dynamic-notch-qs-section', vertical: true});
    const iconRow = new St.BoxLayout({style_class: 'dynamic-notch-qs-icon-row'});
    const sliderRow = new St.BoxLayout({style_class: 'dynamic-notch-qs-slider-row', vertical: true});
    const menuTileRow = new St.BoxLayout({style_class: 'dynamic-notch-qs-menu-row'});
    let hero = null;

    for (const item of getQuickSettingsItems()) {
        const kind = classifyItem(item);
        if (kind === 'toggle') {
            // Defensive guard (known-live defect, see Task 6 brief): the
            // composite SystemItem row and a bare Clutter.Actor grid
            // spacer both also have no `has_menu`/`slider`, so they pass
            // `classifyItem`'s 'toggle' branch too even though neither is a
            // real QuickToggle. buildToggleProxy's bind_property('checked',
            // ...) throws on either. Skip silently — an untitled grid child
            // here is expected, not an error.
            if (item.title == null)
                continue;
            iconRow.add_child(buildToggleProxy(item));
        } else if (kind === 'slider') {
            sliderRow.add_child(buildSliderProxy(item));
        } else if (!hero) {
            hero = buildMenuToggleProxy(item);
            hero.add_style_class_name('dynamic-notch-qs-hero');
        } else {
            menuTileRow.add_child(buildMenuToggleProxy(item));
        }
    }

    section.add_child(iconRow);
    if (hero)
        section.add_child(hero);
    section.add_child(sliderRow);
    section.add_child(menuTileRow);
    return section;
}
