// lib/quickSettingsProxy.js
import GObject from 'gi://GObject';
import {bindMappedIcon} from './icons.js';

// St, Clutter and Main all require the running GNOME Shell process (St/
// Clutter need typelibs only registered by gnome-shell itself; Main is a
// resource:// ES module that only exists inside it) — none resolve under
// plain `gjs`. All are deferred so this file still loads standalone for the
// pure, testable exports (`classifyItem`, `pickLayout`), per the brief's "same split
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

/**
 * Builds a custom-styled St.Button that proxies a real simple QuickToggle:
 * forwards activation to it and mirrors its visual state one-way. Never
 * sets `proxy.checked` itself — that property is driven entirely by the
 * `bind_property` below, so the displayed state can never desync from the
 * real toggle no matter how many clicks get forwarded. (Its `toggle_mode`
 * flip on release is undone at once by the real toggle's own flip; a menu
 * tile has no toggle_mode, since its click never flips the real item.)
 *
 * With `opensMenu` it is the compact tile for a secondary QuickMenuToggle
 * (power profile, extra VPNs, ...; the mockup's "Balanced" tile): same look,
 * but the label is the real item's current value (`subtitle`, falling back
 * to `title` when it has none), the full "title: value" goes to the
 * accessible name, and a click opens the real flyout like
 * `buildMenuToggleProxy` does.
 * @param {St.Button} realItem the real QuickToggle from getQuickSettingsItems()
 * @param {boolean} [opensMenu] realItem is a QuickMenuToggle shown compactly
 * @returns {St.Button}
 */
export function buildToggleProxy(realItem, opensMenu = false) {
    const St = imports.gi.St;
    const Clutter = imports.gi.Clutter;

    const proxy = new St.Button({
        style_class: 'dynamic-notch-qs-tile',
        // Not for a menu tile: St.Button would flip its own `checked` on
        // release, and opening the flyout never flips it back.
        toggle_mode: !opensMenu,
        can_focus: true,
        reactive: true,
        track_hover: true,
    });

    // Mockup tile: icon top-left, state dot top-right, label at the bottom.
    const icon = new St.Icon({style_class: 'dynamic-notch-qs-tile-icon', x_expand: true, x_align: Clutter.ActorAlign.START});
    // The dot's 3px accent halo is its own circle behind it: St draws a spread
    // box-shadow square and a background under the border, so neither works.
    // Nudged so the dot itself sits on the content corner, as in the mockup.
    const dot = new St.Widget({
        style_class: 'dynamic-notch-qs-tile-dot',
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const halo = new St.Bin({
        style_class: 'dynamic-notch-qs-tile-halo',
        child: dot,
        y_align: Clutter.ActorAlign.START,
        translation_x: 3,
        translation_y: -3,
    });
    const top = new St.BoxLayout();
    top.add_child(icon);
    top.add_child(halo);
    const label = new St.Label({style_class: 'dynamic-notch-qs-tile-label', y_expand: true, y_align: Clutter.ActorAlign.END});
    const box = new St.BoxLayout({style_class: 'dynamic-notch-qs-toggle-box', vertical: true, x_expand: true, y_expand: true});
    box.add_child(top);
    box.add_child(label);
    proxy.set_child(box);

    // One-way mirrors: real item -> proxy, never the reverse.
    realItem.bind_property('checked', proxy, 'checked', GObject.BindingFlags.SYNC_CREATE);
    realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);
    bindMappedIcon(realItem, icon);
    if (opensMenu) {
        const syncLabel = () => {
            label.text = realItem.subtitle || realItem.title || '';
            proxy.accessible_name = [realItem.title, realItem.subtitle].filter(Boolean).join(': ');
        };
        syncLabel();
        realItem.connectObject('notify::title', syncLabel, 'notify::subtitle', syncLabel, proxy);
    } else {
        realItem.bind_property('title', label, 'text', GObject.BindingFlags.SYNC_CREATE);
    }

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
        // Off: back to the stylesheet, whose `.dynamic-notch-light` descendant
        // rules restyle it live on a theme flip.
        proxy.set_style(proxy.checked ? _qsOnTileStyle() : null);
        // The dot's "on" colour is CSS (`.dynamic-notch-qs-tile-on` descendant
        // rules), so light mode can pick a darker shade.
        halo.set_style(proxy.checked ? `background-color: rgba(${_qsAccentRgb}, 0.13);` : null);
    };
    // The bind_property('checked', ...) above already fired its initial
    // SYNC_CREATE sync before this listener existed to react to it, so a
    // real toggle already "on" at enable() time would otherwise show the
    // "off" look until its next real state change. Run the same update once
    // manually to cover that initial state.
    updateCheckedStyle();
    proxy.connect('notify::checked', updateCheckedStyle);

    if (opensMenu) {
        _bindRealFlyout(proxy, realItem.menu);
        proxy.connect('clicked', () => _toggleRealMenu(realItem.menu));
        return proxy;
    }

    // Forward activation only; never run the real toggle's logic ourselves.
    // St.Button's 'clicked' signal requires its button-index argument on
    // every emit (GObject signals can't omit declared parameters).
    proxy.connect('clicked', (_actor, button) => realItem.emit('clicked', button));

    return proxy;
}

// Thumb diameter (CSS `.dynamic-notch-qs-slider-thumb`), to centre it on the
// fill's end.
const QS_SLIDER_THUMB_SIZE = 13;

/**
 * Builds a custom-styled slider that proxies a real QuickSlider (volume,
 * brightness, ...): icon, a track (unfilled bar, accent fill, round thumb)
 * that stretches over the row, and a percent label. Everything mirrors
 * `realItem.slider.value` one-way via a `notify::value` listener; the
 * proxy's own click/drag handler only ever writes `realItem.slider.value`
 * directly, never the fill itself, so the fill can't desync from the real
 * slider no matter how it got dragged.
 * @param {St.Widget} realItem the real QuickSlider from getQuickSettingsItems()
 * @returns {St.Widget}
 */
export function buildSliderProxy(realItem) {
    const St = imports.gi.St;
    const Clutter = imports.gi.Clutter;

    const proxy = new St.BoxLayout({style_class: 'dynamic-notch-qs-slider'});

    // One-way mirror: real item -> proxy, never the reverse.
    realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);

    const icon = new St.Icon({
        style_class: 'dynamic-notch-qs-slider-icon',
        y_align: Clutter.ActorAlign.CENTER,
    });
    bindMappedIcon(realItem, icon);
    proxy.add_child(icon);

    // Bar, fill and thumb stacked in a reactive strip as tall as the whole row
    // (a 5px bar alone would be a hard target); BinLayout centres each child
    // vertically.
    const track = new St.Widget({
        style_class: 'dynamic-notch-qs-slider-track',
        layout_manager: new Clutter.BinLayout(),
        reactive: true,
        track_hover: true,
        x_expand: true,
        y_expand: true,
    });
    const bar = new St.Widget({
        style_class: 'dynamic-notch-qs-slider-bar',
        x_expand: true,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const fill = new St.Widget({
        style_class: 'dynamic-notch-qs-slider-fill',
        style: `background-color: rgb(${_qsAccentRgb});`,
        x_expand: true, // BinLayout only honours x_align on expanding children
        x_align: Clutter.ActorAlign.START,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const thumb = new St.Widget({
        style_class: 'dynamic-notch-qs-slider-thumb',
        style: `border-color: rgb(${_qsAccentRgb});`,
        x_expand: true, // BinLayout only honours x_align on expanding children
        x_align: Clutter.ActorAlign.START,
        y_align: Clutter.ActorAlign.CENTER,
    });
    track.add_child(bar);
    track.add_child(fill);
    track.add_child(thumb);
    proxy.add_child(track);

    const valueLabel = new St.Label({
        style_class: 'dynamic-notch-qs-slider-value',
        y_align: Clutter.ActorAlign.CENTER,
    });
    proxy.add_child(valueLabel);

    // Thumb travel: the allocated width (0 until first allocation; `.width`
    // would ask an off-stage actor for its theme node).
    const span = () => Math.max(track.get_allocation_box().get_width() - QS_SLIDER_THUMB_SIZE, 0);

    // One-way mirror: real slider value (and our own track width, which only
    // settles after allocation) -> fill/thumb/label, never the reverse.
    const sync = () => {
        const value = Math.min(Math.max(realItem.slider.value, 0), 1);
        fill.set_width(Math.round(QS_SLIDER_THUMB_SIZE / 2 + span() * value));
        thumb.translation_x = Math.round(span() * value);
        valueLabel.text = `${Math.round(value * 100)}`;
    };
    sync();
    // connectObject (not a bare connect()) ties this connection on the REAL
    // slider to `proxy`'s lifetime, so it's torn down automatically when
    // the proxy is destroyed/rebuilt instead of outliving it on the real
    // object every enable()/disable() cycle (Finding I1).
    realItem.slider.connectObject('notify::value', sync, proxy);
    // A width change is notified mid-allocation, where resizing the fill would
    // not take until some later relayout: resync just before the next frame.
    const laters = global.compositor.get_laters();
    let laterId = 0;
    const widthId = track.connect('notify::width', () => {
        laterId ||= laters.add(imports.gi.Meta.LaterType.BEFORE_REDRAW, () => {
            laterId = 0;
            sync();
            return false;
        });
    });
    // On the track itself (destroyed with the proxy, after its own handlers):
    // a width change during teardown can't queue a sync on disposed actors.
    track.connect('destroy', () => {
        track.disconnect(widthId);
        if (laterId)
            laters.remove(laterId);
        laterId = 0;
    });

    // Click/drag -> real slider value only; `sync` above (triggered by the
    // real slider's own `notify::value`) is the only thing that ever moves
    // the fill.
    const setFromEventX = eventX => {
        const [trackX] = track.get_transformed_position();
        realItem.slider.value = Math.min(Math.max((eventX - trackX - QS_SLIDER_THUMB_SIZE / 2) / Math.max(span(), 1), 0), 1);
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
 *
 * Visible is not enough (2026-10-27 Task 5, measured live): `qsMenu.actor`
 * sits BELOW the island popup in `Main.uiGroup`, so the flyout painted behind
 * it; and the flyout's real position comes from its `_overlay` (bound to the
 * hidden `_boxPointer`, stage (0,0)) plus a Y BindConstraint to the real item,
 * which overrode the old `set_position()`. Each item's own PopupMenuManager
 * grabs the flyout on open, so every click landing on the island popup on top
 * of it counted as "outside" and closed it. So while open, also raise
 * `qsMenu.actor` (reorder within its own parent, no reparenting) just above
 * the popup holding `anchor`, and slide it by translation (see `_placeFlyout`).
 * @param {import('resource:///org/gnome/shell/ui/quickSettings.js').QuickSettingsMenu} qsMenu
 * @param {boolean} visible
 * @param {?Clutter.Actor} anchor our proxy that opened the flyout
 */
function _setRealMenuAncestorVisible(qsMenu, visible, anchor) {
    if (visible) {
        if (_openMenuToggleCount++ === 0) {
            const actor = qsMenu.actor;
            const parent = actor.get_parent();
            _ancestorRestore = {
                parent,
                next: actor.get_next_sibling(),
                tx: actor.translation_x,
                ty: actor.translation_y,
                actorVisible: actor.visible,
                bpVisible: qsMenu._boxPointer.visible,
            };
            let popup = anchor;
            while (popup && popup.get_parent() !== parent)
                popup = popup.get_parent();
            parent.set_child_above_sibling(actor, popup ?? null);
            actor.show();
            qsMenu._boxPointer.hide();
        }
    } else if (_openMenuToggleCount > 0 && --_openMenuToggleCount === 0) {
        _restoreRealMenuAncestor(qsMenu);
    }
}

// Original stacking slot / translation of `qsMenu.actor`, captured when the
// first flyout opens; null while nothing is open.
let _ancestorRestore = null;
// The real flyout currently open through one of our proxies, if any.
let _openFlyout = null;

// Puts `qsMenu.actor` back exactly as captured (stacking slot, translation,
// own and `_boxPointer` visibility -- stock leaves both hidden while closed).
function _restoreRealMenuAncestor(qsMenu) {
    if (!_ancestorRestore)
        return;
    const actor = qsMenu.actor;
    const {parent, next, tx, ty, actorVisible, bpVisible} = _ancestorRestore;
    _ancestorRestore = null;
    actor.translation_x = tx;
    actor.translation_y = ty;
    // shortcut: if the original next sibling was destroyed meanwhile, the
    // actor stays raised (harmless while hidden); track prev too if that matters.
    if (next?.get_parent() === parent)
        parent.set_child_below_sibling(actor, next);
    qsMenu._boxPointer.visible = bpVisible;
    actor.visible = actorVisible;
}

/**
 * Slides the shared ancestor (`qsMenu.actor`, via translation -- layout and
 * the real constraints stay untouched) so the open flyout `menu` sits centered
 * under `anchor`, clamped inside the anchor's monitor. Self-correcting: it
 * measures where the flyout actually landed, so it is run on open and from
 * the flyout's own `notify::allocation` (translation never re-triggers
 * allocation, so no loop).
 */
function _placeFlyout(qsMenu, menu, anchor) {
    const [mx, my] = menu.actor.get_transformed_position();
    const [ax, ay] = anchor.get_transformed_position();
    const [aw, ah] = anchor.get_transformed_size();
    if ([mx, my, ax, ay].some(Number.isNaN))
        return;
    // Allocated width, not `.width`: right after show() that getter returns the
    // natural width (374) while the overlay still allocates it 390 (measured).
    const width = menu.actor.get_allocation_box().get_width();
    const [, height] = menu.actor.get_preferred_height(width);
    const mon = _Main.layoutManager.findMonitorForActor(anchor) ?? _Main.layoutManager.primaryMonitor;
    const x = Math.min(Math.max(ax + aw / 2 - width / 2, mon.x), mon.x + mon.width - width);
    const y = Math.min(ay + ah, mon.y + mon.height - height);
    qsMenu.actor.translation_x += Math.round(x - mx);
    qsMenu.actor.translation_y += Math.round(y - my);
}

/**
 * Wires a real flyout (`realMenu`, a QuickToggleMenu) to our `proxy`: shows
 * and places it in front of the island popup while open (see
 * `_setRealMenuAncestorVisible`), and closes it if the proxy goes away (island
 * popup closed programmatically, disable()). Both real-object connections are
 * tied to `proxy`'s lifetime.
 */
function _bindRealFlyout(proxy, realMenu) {
    const qsMenu = _Main.panel.statusArea.quickSettings.menu;
    let openedFromProxy = false;
    realMenu.connectObject('open-state-changed', (_menu, isOpen) => {
        if (isOpen ? qsMenu.isOpen || !proxy.mapped : !openedFromProxy)
            return;
        openedFromProxy = isOpen;
        _openFlyout = isOpen ? realMenu : null;
        _setRealMenuAncestorVisible(qsMenu, isOpen, proxy);
        // A reopen keeps its previous allocation, so notify::allocation
        // below never fires for it; the first open has none yet (NaN, skipped).
        if (isOpen)
            _placeFlyout(qsMenu, realMenu, proxy);
    }, proxy);
    realMenu.actor.connectObject('notify::allocation', () => {
        if (openedFromProxy)
            _placeFlyout(qsMenu, realMenu, proxy);
    }, proxy);
    proxy.connect('notify::mapped', () => {
        if (openedFromProxy && !proxy.mapped)
            realMenu.close();
    });
}

/**
 * Forces the shared ancestor touched by `_setRealMenuAncestorVisible` back
 * to the state captured before the first flyout opened (stock: hidden, at its
 * original stacking slot, untranslated) and resets the ref-count, regardless
 * of what it currently thinks is open. A proxy normally closes its own open
 * flyout as it is unmapped on destruction (`_bindRealFlyout`'s
 * `notify::mapped`), so the count is already back to 0 by then; this is the
 * belt-and-braces reset `extension.js`'s teardown runs anyway, so a real Quick
 * Settings internal never stays stuck hidden/raised/translated past this
 * extension's own lifetime.
 */
export function resetMenuToggleAncestor() {
    if (!_Main)
        return;
    const qsMenu = _Main.panel.statusArea.quickSettings.menu;
    // Real close of a still-open flyout, so its own PopupMenuManager pops its
    // modal grab (not qsMenu.close(): that would also close/hide `_boxPointer`).
    _openFlyout?.close();
    _openFlyout = null;
    _openMenuToggleCount = 0;
    _restoreRealMenuAncestor(qsMenu);
}

/**
 * Builds a "hero"-style tile that proxies a real QuickMenuToggle (network,
 * VPN, power profile, ...): shows title/subtitle bound one-way like
 * `buildToggleProxy`, but clicking it opens the **real** `realItem.menu`
 * (repositioned under the clicked tile) instead of rebuilding that flyout's
 * contents — reuses the native picker UI rather than re-implementing it.
 * @param {St.Button} realItem the real QuickMenuToggle from getQuickSettingsItems()
 * @param {boolean} [hero] the large tile: accent icon chip and a chevron
 * @returns {St.Button}
 */
export function buildMenuToggleProxy(realItem, hero = false) {
    const St = imports.gi.St;
    const Clutter = imports.gi.Clutter;

    const proxy = new St.Button({
        style_class: hero ? 'dynamic-notch-qs-tile dynamic-notch-qs-hero' : 'dynamic-notch-qs-tile',
        can_focus: true,
        reactive: true,
        track_hover: true,
    });

    const icon = new St.Icon({style_class: 'dynamic-notch-qs-tile-icon'});
    // Only styled on the hero (CSS), where it becomes the accent chip.
    const chip = new St.Bin({style_class: 'dynamic-notch-qs-tile-chip', child: icon, y_align: Clutter.ActorAlign.CENTER});
    const title = new St.Label({style_class: 'dynamic-notch-qs-tile-label'});
    const subtitle = new St.Label({style_class: 'dynamic-notch-qs-tile-subtitle'});
    const text = new St.BoxLayout({
        style_class: 'dynamic-notch-qs-tile-text',
        vertical: true,
        x_expand: true,
        y_align: Clutter.ActorAlign.CENTER,
    });
    text.add_child(title);
    text.add_child(subtitle);
    const box = new St.BoxLayout({style_class: 'dynamic-notch-qs-tile-box', x_expand: true});
    box.add_child(chip);
    box.add_child(text);
    if (hero) {
        box.add_child(new St.Label({
            style_class: 'dynamic-notch-qs-tile-chevron',
            text: '\u203a',
            y_align: Clutter.ActorAlign.CENTER,
        }));
    }
    proxy.set_child(box);

    // One-way mirrors: real item -> proxy, never the reverse. `checked`
    // (Finding C1 point 1) so the tile's on/off look is correct even
    // before it's ever clicked, same as `buildToggleProxy`.
    realItem.bind_property('checked', proxy, 'checked', GObject.BindingFlags.SYNC_CREATE);
    realItem.bind_property('title', title, 'text', GObject.BindingFlags.SYNC_CREATE);
    realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);
    if ('subtitle' in realItem)
        realItem.bind_property('subtitle', subtitle, 'text', GObject.BindingFlags.SYNC_CREATE);
    // No empty second line (wired has no subtitle): keeps the title centred.
    const syncSubtitle = () => (subtitle.visible = !!subtitle.text);
    syncSubtitle();
    subtitle.connect('notify::text', syncSubtitle);
    bindMappedIcon(realItem, icon);

    // Styling hook for the theme-accent "on" background, driven by the
    // bound `checked` above. add/remove (not buildToggleProxy's full
    // set_style_class_name overwrite) so the hero class survives.
    const updateCheckedStyle = () => {
        if (proxy.checked) {
            proxy.add_style_class_name('dynamic-notch-qs-tile-on');
            proxy.set_style(_qsOnTileStyle());
        } else {
            proxy.remove_style_class_name('dynamic-notch-qs-tile-on');
            proxy.set_style(null);
        }
        // Hero chip: solid accent while on (white glyph from CSS), neutral off.
        if (hero) {
            chip.set_style(proxy.checked
                ? `background-color: rgb(${_qsAccentRgb}); box-shadow: 0 5px 12px rgba(${_qsAccentRgb}, 0.2);`
                : null);
        }
    };
    // Same initial-sync gap as buildToggleProxy (Step 2b): the
    // bind_property('checked', ...) above already fired before this
    // listener existed, so run the same update once manually.
    updateCheckedStyle();
    proxy.connect('notify::checked', updateCheckedStyle);

    _bindRealFlyout(proxy, realItem.menu);

    // Open the real flyout rather than rebuilding it; `_bindRealFlyout`
    // places it under this tile. (A pointer re-click never gets here while
    // open -- the flyout's own grab closes it on that press -- but keyboard
    // activation does.)
    proxy.connect('clicked', () => _toggleRealMenu(realItem.menu));

    return proxy;
}

function _toggleRealMenu(menu) {
    if (menu.isOpen)
        menu.close();
    else
        menu.open();
}

/**
 * Finds GNOME's real Settings and Lock Screen buttons -- `QuickSettingsItem`s
 * inside the composite `SystemItem` (the grid child `buildQuickSettingsSection`
 * skips as untitled). Found structurally, since none is exported: the
 * SystemItem is the only grid child exposing `powerToggle`; Lock is the child
 * with the lock icon, Settings the one whose child icon is the Settings app's
 * own icon (that's how the real SettingsItem sets it; its `iconName` reads
 * back as the app id, not a symbolic name). Power is the ShutdownItem, the
 * child whose flyout is the SystemItem's own `menu` (system.js sets
 * `this.menu = shutdownItem.menu`).
 * @returns {{settings?: St.Button, lock?: St.Button, power?: St.Button}}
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
        else if (c.menu && c.menu === system.menu)
            found.power = c;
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

    const icon = new St.Icon({style_class: 'dynamic-notch-qs-footer-icon'});
    proxy.set_child(icon);

    realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);
    realItem.bind_property('accessible-name', proxy, 'accessible-name', GObject.BindingFlags.SYNC_CREATE);
    // Mirror the icon actually shown: St derives the child St.Icon's gicon even
    // from icon-name (Lock/Power too), so this branch is the normal one.
    bindMappedIcon(realItem.child instanceof St.Icon && realItem.child.gicon ? realItem.child : realItem, icon);

    // Power's real 'clicked' only opens its real flyout (Suspend / Restart /
    // Power Off / Log Out ...); dismiss the island once an action in it is
    // picked, like stock's closeQuickSettings(), not on the click itself.
    if (realItem.menu) {
        _bindRealFlyout(proxy, realItem.menu);
        realItem.menu.connectObject('activate', () => onActivate?.(), proxy);
    }

    proxy.connect('clicked', (_actor, button) => {
        realItem.emit('clicked', button);
        if (!realItem.menu)
            onActivate?.();
    });

    return proxy;
}

/**
 * Footer row of round buttons proxying GNOME's real Lock Screen, Power Off and
 * Settings menu items. Each is skipped if the real item isn't there, and hides itself when
 * GNOME hides the real one (lockdown, no Settings app, ...).
 * @param {?function} onActivate see buildFooterButtonProxy
 * @returns {St.BoxLayout}
 */
function buildFooterRow(onActivate) {
    const St = imports.gi.St;
    const row = new St.BoxLayout({style_class: 'dynamic-notch-qs-footer-row'});
    const {settings, lock, power} = _getFooterItems();
    for (const item of [lock, power, settings]) { // mockup order
        if (item)
            row.add_child(buildFooterButtonProxy(item, onActivate));
    }
    // Full-width row so its top hairline spans the section; buttons stay
    // right-aligned behind a spacer (only when there are any, so an empty row
    // still hides).
    if (row.get_n_children() > 0)
        row.insert_child_at_index(new St.Widget({x_expand: true}), 0);
    return row;
}

/**
 * Pure layout choice for the Quick Settings section, on the real grid's
 * children (or plain objects with `visible`/`slider`/`has_menu`/`title`):
 * drops items GNOME currently hides (no hardware yet, not configured, ...)
 * and untitled non-toggles (the composite SystemItem, grid spacers), sorts the
 * rest by `classifyItem`, and makes the first VISIBLE menu toggle the hero.
 * @param {object[]} items
 * @returns {{toggles: object[], sliders: object[], hero: ?object, menuToggles: object[]}}
 */
export function pickLayout(items) {
    const toggles = [], sliders = [], menuToggles = [];
    for (const item of items) {
        // `in` guard: don't assume every grid child has a `visible` property.
        if ('visible' in item && !item.visible)
            continue;
        const kind = classifyItem(item);
        if (kind === 'slider')
            sliders.push(item);
        else if (kind === 'menu-toggle')
            menuToggles.push(item);
        else if (item.title != null) // SystemItem / bare spacer: not a QuickToggle
            toggles.push(item);
    }
    return {toggles, sliders, hero: menuToggles[0] ?? null, menuToggles: menuToggles.slice(1)};
}

// The mockup's toggle row holds four tiles.
const TOGGLES_PER_ROW = 4;

/**
 * Assembles the whole Quick Settings section in the mockup's order: a hero
 * tile for the first visible menu-toggle (network/wired, typically) side by
 * side with the next menu-toggle, the slider row, the toggle rows (simple
 * toggles, then any remaining menu-toggles as compact value tiles, four per
 * row), and the
 * Lock/Power/Settings footer row. Empty rows are hidden so they take no
 * spacing.
 *
 * Built from a snapshot of the real grid, but GNOME fills that grid and flips
 * its items' `visible` asynchronously (NM client, Bluetooth/power-profile
 * proxies, mixer stream, ...), so `onLayoutChanged` is called whenever any
 * grid item's `visible` changes or the grid gains/loses a child; the caller
 * rebuilds (coalesced). Those connections on real objects are tied to the
 * returned section, so destroying it (rebuild, disable) disconnects them.
 * @param {?function} onFooterActivate called after a footer button forwards its click
 * @param {?function} onLayoutChanged called when the real grid's layout may have changed
 * @returns {St.Widget}
 */
export function buildQuickSettingsSection(onFooterActivate, onLayoutChanged) {
    const St = imports.gi.St;
    const Clutter = imports.gi.Clutter;

    const section = new St.BoxLayout({style_class: 'dynamic-notch-qs-section', vertical: true});
    const heroRow = new St.BoxLayout({style_class: 'dynamic-notch-qs-hero-row'});
    const sliderRow = new St.BoxLayout({style_class: 'dynamic-notch-qs-slider-row', vertical: true});

    const items = getQuickSettingsItems();
    const changed = () => onLayoutChanged?.();
    // Every item, visible or not: an invisible one appearing is the point.
    for (const item of items)
        item.connectObject('notify::visible', changed, section);
    _Main.panel.statusArea.quickSettings.menu._grid.connectObject(
        'child-added', changed, 'child-removed', changed, section);

    const {toggles, sliders, hero, menuToggles} = pickLayout(items);
    if (hero) {
        const heroTile = buildMenuToggleProxy(hero, true);
        heroTile.x_expand = true;
        heroRow.add_child(heroTile);
    }
    // The first other menu tile sits next to the hero at its content width;
    // the rest join the toggle row as compact tiles showing their value.
    const [pairTile, ...compactTiles] = menuToggles;
    if (pairTile) {
        const tile = buildMenuToggleProxy(pairTile);
        tile.add_style_class_name('dynamic-notch-qs-pair');
        heroRow.add_child(tile);
    }
    for (const item of sliders)
        sliderRow.add_child(buildSliderProxy(item));
    // Toggle tiles at their own width (76-120px from CSS, mockup 76/96),
    // left-aligned, at most TOGGLES_PER_ROW per row so a crowded laptop row
    // wraps instead of widening the panel.
    const tiles = [
        ...toggles.map(item => buildToggleProxy(item)),
        ...compactTiles.map(item => buildToggleProxy(item, true)),
    ];
    const iconRows = [];
    for (let i = 0; i < tiles.length; i += TOGGLES_PER_ROW) {
        const row = new St.BoxLayout({style_class: 'dynamic-notch-qs-icon-row', x_align: Clutter.ActorAlign.START});
        for (const tile of tiles.slice(i, i + TOGGLES_PER_ROW))
            row.add_child(tile);
        iconRows.push(row);
    }

    const footerRow = buildFooterRow(onFooterActivate);
    const rows = [heroRow, sliderRow, ...iconRows, footerRow];
    for (const row of rows)
        section.add_child(row);
    for (const row of rows)
        row.visible = row.get_n_children() > 0;
    return section;
}
