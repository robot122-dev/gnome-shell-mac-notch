// lib/quickSettingsProxy.js
import GObject from 'gi://GObject';

import {themeIsDark} from './theme.js';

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

// Accent color (as an 'r, g, b' decimal triple, for building rgba(...)
// strings) for the "on" look of a Quick Settings tile, kept in sync with
// the pill's own theme by Island.applyTheme() -> setQsAccentRgb() -- the
// same hex-from-ThemeWatcher path the pill itself is themed from (Finding
// I4 point 3), not a second theming mechanism. Falls back to GNOME's own
// default accent blue until the first applyTheme() call lands.
let _qsAccentRgb = '53, 132, 228';

export function setQsAccentRgb(rgb) {
    _qsAccentRgb = rgb;
}

// A low-alpha accent tint, not a solid fill -- matches the approved visual
// reference's own computed CSS for an "on" tile exactly (~16% fill /
// ~22% border), confirmed via the reference's devtools rather than guessed.
function _qsOnTileStyle() {
    return `background-color: rgba(${_qsAccentRgb}, 0.16); border-color: rgba(${_qsAccentRgb}, 0.22);`;
}

// Neutral ("off") tile / volume-row overlay. stylesheet.css's own
// `.dynamic-notch-qs-tile`/`.dynamic-notch-qs-slider` rules already match
// the reference's dark computed CSS exactly, so dark mode needs no inline
// override at all; light mode gets the same ink-tint judgment call as
// lib/notch.js's media card (see its comment) -- same alpha magnitude,
// tinted dark instead of white since the surface itself is already
// near-white in light mode.
function _qsNeutralOverrideStyle() {
    return themeIsDark()
        ? null
        : 'background-color: rgba(41, 40, 37, 0.043); border-color: rgba(41, 40, 37, 0.035);';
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
    realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);
    if ('gicon' in realItem)
        realItem.bind_property('gicon', icon, 'gicon', GObject.BindingFlags.SYNC_CREATE);
    if ('iconName' in realItem)
        realItem.bind_property('icon-name', icon, 'icon-name', GObject.BindingFlags.SYNC_CREATE);

    // Styling hook for the theme-accent background (mirrors GNOME's own
    // `.quick-toggle:checked` rule); driven by the bound `checked` above,
    // never set directly.
    const updateCheckedStyle = () => {
        proxy.set_style_class_name(proxy.checked
            ? 'dynamic-notch-qs-tile dynamic-notch-qs-tile-on'
            : 'dynamic-notch-qs-tile');
        // Accent-driven "on" color (Finding I4 point 3) layered on top of
        // the class above as an inline override, since the class alone is
        // a static stylesheet color that can't track a live theme change.
        proxy.set_style(proxy.checked ? _qsOnTileStyle() : _qsNeutralOverrideStyle());
    };
    // The bind_property('checked', ...) above already fired its initial
    // SYNC_CREATE sync before this listener existed to react to it, so a
    // real toggle already "on" at enable() time would otherwise show the
    // "off" look until its next real state change. Run the same update once
    // manually to cover that initial state.
    updateCheckedStyle();
    proxy.connect('notify::checked', updateCheckedStyle);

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
    const neutralStyle = _qsNeutralOverrideStyle();
    if (neutralStyle)
        proxy.set_style(neutralStyle);

    // One-way mirror: real item -> proxy, never the reverse.
    realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);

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
    // connectObject (not a bare connect()) ties this connection on the REAL
    // slider to `proxy`'s lifetime, so it's torn down automatically when
    // the proxy is destroyed/rebuilt instead of outliving it on the real
    // object every enable()/disable() cycle (Finding I1).
    realItem.slider.connectObject('notify::value', syncFill, proxy);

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

// Ref-counts how many of our menu-toggle tiles currently have their real
// flyout (`realItem.menu`, a QuickToggleMenu) open, since more than one
// (network hero, power profile, Bluetooth, ...) can exist independently.
// See `_setRealMenuAncestorVisible` for why this bookkeeping exists at all.
let _openMenuToggleCount = 0;

/**
 * Makes a single real per-item flyout (`realItem.menu`, a QuickToggleMenu)
 * actually paint, without reparenting anything and without showing the
 * real Quick Settings popup's own duplicate grid alongside it.
 *
 * Confirmed via gresource-extracted `quickSettings.js` (GNOME Shell 46):
 * `QuickSettingsMenu._completeAddItem()` parents every item's `menu.actor`
 * under `this._overlay`, itself only ever a child of the big
 * `QuickSettingsMenu`'s own `.actor` (`Main.panel.statusArea.quickSettings
 * .menu.actor`) — an ancestor that starts hidden and is only ever shown by
 * `QuickSettingsMenu.open()`, which this extension deliberately never
 * calls (we never open the real big Quick Settings popup; we only ever
 * read its grid once, in `getQuickSettingsItems()`). `QuickToggleMenu.open()`
 * (same file) only ever shows its OWN `actor`, never that ancestor — so
 * `realItem.menu.open()` alone (the original code) leaves the real flyout
 * "open" but nested inside an invisible ancestor: this is the actual bug
 * behind "menu tiles don't work" (Finding C1), confirmed by reading the
 * real source rather than guessing.
 *
 * The brief's first suggestion — forward the click to `realItem` and let
 * the real code manage the flyout's own visibility — doesn't hold up:
 * `realItem`'s own 'clicked' signal (wired in quickSettings.js) toggles the
 * underlying feature, not the menu; the real "open the menu" affordance
 * (the arrow sub-button's own click) already calls `this.menu.open()`
 * directly, exactly what this file already did, and it only ever renders
 * in stock GNOME because the user can only reach that arrow by having
 * already opened the big Quick Settings popup themselves — satisfying the
 * same ancestor requirement this function now satisfies explicitly.
 *
 * Smallest viable alternative, since reparenting `item.menu.actor` out of
 * `_overlay` is exactly the mistake this project's anti-goals forbid:
 * show just the shared ancestor (`QuickSettingsMenu.actor`) and hide its
 * own content (`_boxPointer`, which holds the real duplicate grid) for as
 * long as at least one of our tiles' real flyouts is open. Two visibility
 * pokes on the real object, same "reach into the real actor directly,
 * bypass the class's own open()-side-effects" style this project's own
 * island.js already uses for its own menu's bounce animation.
 * @param {import('resource:///org/gnome/shell/ui/quickSettings.js').QuickSettingsMenu} qsMenu
 * @param {boolean} visible
 */
function _setRealMenuAncestorVisible(qsMenu, visible) {
    if (visible) {
        if (_openMenuToggleCount++ === 0) {
            qsMenu.actor.show();
            qsMenu._boxPointer.hide();
        }
    } else if (_openMenuToggleCount > 0 && --_openMenuToggleCount === 0) {
        qsMenu._boxPointer.show();
        qsMenu.actor.hide();
    }
}

/**
 * Forces the shared ancestor touched by `_setRealMenuAncestorVisible` back
 * to its pristine (fully hidden) state and resets the ref-count, regardless
 * of what it currently thinks is open. A proxy tile destroyed while its
 * real flyout is still open (e.g. `disable()` running mid-interaction)
 * never gets to decrement the count itself, since its `connectObject`
 * listener (see `buildMenuToggleProxy`) is torn down with it rather than
 * firing one last synthetic "closed" — called from `extension.js`'s
 * `disable()` for exactly that case, so a real Quick Settings internal
 * never stays stuck hidden/unhidden past this extension's own lifetime.
 */
export function resetMenuToggleAncestor() {
    _openMenuToggleCount = 0;
    if (!_Main)
        return;
    const qsMenu = _Main.panel.statusArea.quickSettings.menu;
    qsMenu._boxPointer.show();
    qsMenu.actor.hide();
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

    // One-way mirrors: real item -> proxy, never the reverse. `checked`
    // (Finding C1 point 1) so the tile's on/off look is correct even
    // before it's ever clicked, same as `buildToggleProxy`.
    realItem.bind_property('checked', proxy, 'checked', GObject.BindingFlags.SYNC_CREATE);
    realItem.bind_property('title', title, 'text', GObject.BindingFlags.SYNC_CREATE);
    realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);
    if ('subtitle' in realItem)
        realItem.bind_property('subtitle', subtitle, 'text', GObject.BindingFlags.SYNC_CREATE);
    if ('gicon' in realItem)
        realItem.bind_property('gicon', icon, 'gicon', GObject.BindingFlags.SYNC_CREATE);
    if ('iconName' in realItem)
        realItem.bind_property('icon-name', icon, 'icon-name', GObject.BindingFlags.SYNC_CREATE);

    // Styling hook for the theme-accent "on" background, driven by the
    // bound `checked` above. add/remove (not buildToggleProxy's full
    // set_style_class_name overwrite) because buildQuickSettingsSection()
    // adds a 'dynamic-notch-qs-hero' class to the returned hero tile AFTER
    // this function returns -- a full overwrite here would wipe that back
    // out the first time the real item's checked state changes.
    const updateCheckedStyle = () => {
        if (proxy.checked) {
            proxy.add_style_class_name('dynamic-notch-qs-tile-on');
            proxy.set_style(_qsOnTileStyle());
        } else {
            proxy.remove_style_class_name('dynamic-notch-qs-tile-on');
            proxy.set_style(_qsNeutralOverrideStyle());
        }
    };
    // Same initial-sync gap as buildToggleProxy (Step 2b): the
    // bind_property('checked', ...) above already fired before this
    // listener existed, so run the same update once manually.
    updateCheckedStyle();
    proxy.connect('notify::checked', updateCheckedStyle);

    const qsMenu = _Main.panel.statusArea.quickSettings.menu;
    // Tied to `proxy`'s lifetime (not a bare connect() on the real menu),
    // same leak-safety reasoning as the slider fix above (Finding I1) --
    // this is a real Shell object we don't own and must not accumulate
    // listeners on across enable()/disable() cycles.
    realItem.menu.connectObject('open-state-changed',
        (_menu, isOpen) => _setRealMenuAncestorVisible(qsMenu, isOpen), proxy);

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
 * Finds GNOME's real Settings and Lock Screen buttons -- `QuickSettingsItem`s
 * inside the composite `SystemItem` (the grid child `buildQuickSettingsSection`
 * skips as untitled). Found structurally, since none is exported: the
 * SystemItem is the only grid child exposing `powerToggle`; Lock is the child
 * with the lock icon, Settings the one whose child icon is the Settings app's
 * own icon (that's how the real SettingsItem sets it; its `iconName` reads
 * back as the app id, not a symbolic name).
 * shortcut: the fourth button, Power Off, is deliberately not proxied -- its
 * real 'clicked' only opens a QuickToggleMenu flyout, and this file's
 * flyout presentation (see `buildMenuToggleProxy`) doesn't land under the
 * island; see the Task 4 report.
 * @returns {{settings?: St.Button, lock?: St.Button}}
 */
function _getFooterItems() {
    const St = imports.gi.St;
    const Shell = imports.gi.Shell;
    const system = getQuickSettingsItems().find(i => 'powerToggle' in i);
    const settingsIcon = Shell.AppSystem.get_default()?.lookup_app?.('org.gnome.Settings.desktop')?.get_icon();
    const found = {};
    for (const c of system?.child?.get_children?.() ?? []) {
        if (!(c instanceof St.Button) || c === system.powerToggle)
            continue;
        if (c.iconName === 'system-lock-screen-symbolic')
            found.lock = c;
        else if (settingsIcon && c.child instanceof St.Icon && c.child.gicon?.equal(settingsIcon))
            found.settings = c;
    }
    return found;
}

/**
 * Builds a round icon button proxying one real footer item: mirrors its
 * visibility/icon/accessible name one-way and re-emits the real item's own
 * 'clicked' (the real handler does the app launch / lock -- never ours).
 * @param {St.Button} realItem
 * @param {?function} onActivate called after forwarding the click, so the
 *     island popup can dismiss like stock GNOME's closeQuickSettings() would
 * @returns {St.Button}
 */
function buildFooterButtonProxy(realItem, onActivate) {
    const St = imports.gi.St;

    const proxy = new St.Button({
        style_class: 'dynamic-notch-qs-footer-button',
        can_focus: true,
        reactive: true,
        track_hover: true,
    });
    const neutralStyle = _qsNeutralOverrideStyle();
    if (neutralStyle)
        proxy.set_style(neutralStyle);

    const icon = new St.Icon({style_class: 'dynamic-notch-qs-footer-icon'});
    proxy.set_child(icon);

    realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);
    realItem.bind_property('accessible-name', proxy, 'accessible-name', GObject.BindingFlags.SYNC_CREATE);
    // Settings carries its app icon on its own child St.Icon; Lock uses icon-name.
    if (realItem.child instanceof St.Icon && realItem.child.gicon)
        realItem.child.bind_property('gicon', icon, 'gicon', GObject.BindingFlags.SYNC_CREATE);
    else
        realItem.bind_property('icon-name', icon, 'icon-name', GObject.BindingFlags.SYNC_CREATE);

    proxy.connect('clicked', (_actor, button) => {
        realItem.emit('clicked', button);
        onActivate?.();
    });

    return proxy;
}

/**
 * Footer row of round buttons proxying GNOME's real Settings and Lock Screen
 * items. Each is skipped if the real item isn't there, and hides itself when
 * GNOME hides the real one (lockdown, no Settings app, ...).
 * @param {?function} onActivate see buildFooterButtonProxy
 * @returns {St.BoxLayout}
 */
function buildFooterRow(onActivate) {
    const St = imports.gi.St;
    const Clutter = imports.gi.Clutter;
    const row = new St.BoxLayout({
        style_class: 'dynamic-notch-qs-footer-row',
        x_align: Clutter.ActorAlign.END,
    });
    const {settings, lock} = _getFooterItems();
    if (settings)
        row.add_child(buildFooterButtonProxy(settings, onActivate));
    if (lock)
        row.add_child(buildFooterButtonProxy(lock, onActivate));
    return row;
}

/**
 * Assembles the whole Quick Settings section: icon-row of simple toggles,
 * a hero tile for the first menu-toggle (network/wired, typically), a
 * slider row, and any remaining menu-toggles as smaller tiles below it.
 * Built once from the real grid's current children — known limitation:
 * does not react if the real grid's children change later (e.g. a VPN
 * connection appearing mid-session); a future pass can add live
 * reconciliation if that turns out to matter.
 * @param {?function} onFooterActivate called after a footer button forwards its click
 * @returns {St.Widget}
 */
export function buildQuickSettingsSection(onFooterActivate) {
    const St = imports.gi.St;

    const section = new St.BoxLayout({style_class: 'dynamic-notch-qs-section', vertical: true});
    const iconRow = new St.BoxLayout({style_class: 'dynamic-notch-qs-icon-row'});
    const sliderRow = new St.BoxLayout({style_class: 'dynamic-notch-qs-slider-row', vertical: true});
    const menuTileRow = new St.BoxLayout({style_class: 'dynamic-notch-qs-menu-row'});
    let hero = null;

    for (const item of getQuickSettingsItems()) {
        // Skip a real item GNOME itself would hide (no hardware, not
        // configured, ...) outright, before it can become a hero candidate
        // or take a layout slot. Guarded the same defensive way as the
        // `gicon`/`iconName`/`subtitle` checks elsewhere in this file --
        // don't assume every grid child has a `visible` property.
        if ('visible' in item && !item.visible)
            continue;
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
    section.add_child(buildFooterRow(onFooterActivate));
    return section;
}
