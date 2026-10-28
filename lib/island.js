import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {hexToRgb} from './theme.js';
import {setQsAccentRgb} from './quickSettingsProxy.js';

const ISLAND_MARGIN_TOP = 8;
const OPEN_DURATION = 320;
const CLOSE_DURATION = 160;
const COLLAPSED_SCALE = 0.85;

/**
 * Floating top-level container, registered as layoutManager chrome instead
 * of living inside Main.panel. Owns the button + popup menu that Notch used
 * to build directly in the panel's centerBox; Notch (Task 4) will talk to
 * `.menu`/`.button` instead of constructing its own.
 */
export class Island {
    constructor(settings) {
        this._settings = settings;

        this._actor = new St.Widget({style_class: 'dynamic-notch-island'});
        Main.layoutManager.addChrome(this._actor, {
            affectsStruts: false,
            trackFullscreen: true,
        });
        // Re-center on monitor/resolution changes, and on our own width
        // changing (e.g. once the button is added below and gets allocated).
        this._stageWidthId = global.stage.connect('notify::width', () => this._reposition());
        this._actor.connect('notify::width', () => this._reposition());
        this._reposition();

        this._button = new St.Button({
            style_class: 'dynamic-notch-pill',
            reactive: true,
            can_focus: true,
            track_hover: true,
        });
        this._actor.add_child(this._button);

        this._menu = new PopupMenu.PopupMenu(this._button, 0.5, St.Side.TOP);
        this._menu.actor.add_style_class_name('panel-menu');
        this._menu.actor.add_style_class_name('dynamic-notch-popup');
        Main.uiGroup.add_child(this._menu.actor);
        this._menu.actor.hide();
        Main.panel.menuManager.addMenu(this._menu);

        // Clutter emits synthetic enter/leave events (flagged
        // FLAG_GRAB_NOTIFY) when a modal grab starts/ends elsewhere, e.g.
        // opening the real Quick Settings/notification popup -- not a real
        // mouse-enter, and must not be treated as the user hovering the
        // island. Confirmed live against the real popupMenu.js's own
        // identical guard (`_onCapturedEvent`'s ENTER branch) via
        // gresource extraction, GNOME Shell 46.
        this._button.connect('enter-event', (actor, event) => {
            if (event.get_flags() & Clutter.EventFlags.FLAG_GRAB_NOTIFY)
                return Clutter.EVENT_PROPAGATE;
            this.open();
            return Clutter.EVENT_PROPAGATE;
        });
        this._button.connect('clicked', () => this.toggle());
    }

    get menu() {
        return this._menu;
    }

    get button() {
        return this._button;
    }

    get isOpen() {
        return this._menu.isOpen;
    }

    /**
     * Bounces `this._menu.actor` (the real `PopupMenu`'s `BoxPointer`, not
     * `this._actor` — our own permanent floating container holding the
     * always-visible collapsed button/idle row, which `open()`/`close()`
     * must never touch) in from a smaller, transparent start state.
     *
     * `this._menu.open()` is called with no `animate` argument, same as
     * before, so GNOME's own default BoxPointer open animation (opacity
     * fade/slide, gated on a truthy `animate`) never runs — confirmed live
     * against the real `popupMenu.js`/`boxpointer.js` sources, see the task
     * report. `remove_all_transitions()` guards against that internal
     * (inert here, but non-zero-duration when called via `toggle()`
     * elsewhere in real Shell) animation racing our own.
     *
     * `opacity` is eased separately from `scale_x`/`scale_y`: confirmed
     * live that `EASE_OUT_BACK`'s overshoot, applied to `opacity` (a
     * `guint8`, 0-255), wraps mid-animation (e.g. an interpolated ~280
     * lands at 280 mod 256 = 24) instead of clamping — a visible flicker
     * to near-black, not a bounce. Scale has no such range to overflow, so
     * it keeps the overshoot mode; opacity fades in with a plain
     * non-overshooting curve.
     */
    open() {
        if (this._menu.isOpen)
            return;
        this._menu.open();
        const actor = this._menu.actor;
        actor.remove_all_transitions();
        actor.set_pivot_point(0.5, 0.5);
        actor.opacity = 0;
        actor.scale_x = COLLAPSED_SCALE;
        actor.scale_y = COLLAPSED_SCALE;
        actor.ease({
            scale_x: 1,
            scale_y: 1,
            duration: OPEN_DURATION,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
        actor.ease({
            opacity: 255,
            duration: OPEN_DURATION,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    /**
     * Shrinks/fades `this._menu.actor` first, then hands off to the real
     * `this._menu.close()` (no `animate` argument, as before) only once
     * that finishes — the real `BoxPointer.close()` hides the actor as
     * soon as its own (inert, duration-0) animation completes, so calling
     * it up front would hide the actor before our own ease had a chance
     * to play.
     * shortcut: a reopen requested mid-close-animation is dropped (isOpen
     * stays true until onComplete, so open() no-ops); upgrade if that
     * proves visible in practice.
     */
    close() {
        if (!this._menu.isOpen)
            return;
        const actor = this._menu.actor;
        actor.remove_all_transitions();
        actor.ease({
            opacity: 0,
            scale_x: COLLAPSED_SCALE,
            scale_y: COLLAPSED_SCALE,
            duration: CLOSE_DURATION,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => this._menu.close(),
        });
    }

    toggle() {
        if (this._menu.isOpen)
            this.close();
        else
            this.open();
    }

    /**
     * Replaces whatever's shown in the idle row (destroys the previous
     * content, same ownership pattern as Notch.setState's content handling).
     * @param {Clutter.Actor} actor
     */
    setIdleContent(actor) {
        if (this._idleContent)
            this._idleContent.destroy();
        this._idleContent = actor;
        if (actor)
            this._button.set_child(actor);
    }

    /**
     * Adds a permanent Quick Settings section to the popup's content area
     * (`this._menu.box`), independent of Notch's ephemeral content slot
     * (which only ever touches its own `this._content`, never the whole
     * box) — same ownership pattern as `setIdleContent` (destroys the
     * previous content if called again), but targeting the menu's box
     * instead of the button's own child.
     *
     * Per the approved mockup, the ephemeral card must render above this
     * permanent section. `Notch.setState` always adds its card with a
     * plain `add_child` (appends at the end, i.e. visually last/below) —
     * since this section is added once, up front, and the ephemeral card
     * comes and goes later, a plain `add_child` here would leave this
     * section on top instead. Re-sorting to the end of the box on every
     * `child-added` keeps it below any card added before or after it,
     * without touching Notch's own append logic.
     * @param {Clutter.Actor} actor
     */
    setQuickSettingsContent(actor) {
        if (this._qsContent)
            this._qsContent.destroy();
        this._qsContent = actor;
        if (!actor)
            return;

        this._menu.box.add_child(actor);
        if (!this._qsReorderId) {
            this._qsReorderId = this._menu.box.connect('child-added', (box, child) => {
                if (child !== this._qsContent)
                    box.set_child_at_index(this._qsContent, box.get_n_children() - 1);
            });
        }
    }

    /**
     * Themes the pill (`this._button`, the actual visible actor --
     * `this._actor` is just the invisible outer chrome container the pill
     * and idle row sit in, and it has no background of its own that the
     * user would ever see; `.dynamic-notch-pill`'s own stylesheet rule used
     * to hardcode an opaque black fill that fully covered whatever this set
     * on `_actor`, which is why the theme color never reached the screen --
     * Finding I4) and the expanded popup panel (`this._menu.box`, the real
     * PopupMenu's content BoxLayout -- the actual painted surface;
     * `this._menu.actor` is just the BoxPointer wrapper around it). Colors
     * below match the approved visual reference's own computed CSS exactly
     * (dark); light-mode panel values are this implementer's judgment
     * call -- the reference's expanded popup was only ever shown in dark
     * mode (only the idle pill was shown light), so they're scaled from the
     * already-approved light pill values above using the same alpha deltas
     * as the dark versions. Per the reference the pill's own background is
     * intentionally near-neutral in both modes -- the accent is a sparing
     * highlight on the Quick Settings "on" tiles (`setQsAccentRgb` below),
     * not painted across the idle row or panel itself.
     * The panel used to rely solely on the `panel-menu` stylesheet class
     * for its color (i.e. whatever flat color the system GNOME theme's own
     * `.panel-menu` rule happens to have), which is why it never matched
     * the reference -- moved here to the same inline-style-on-callback
     * mechanism as the pill, rather than leaving two different theming
     * mechanisms side by side.
     * shortcut: no backdrop-filter/blur -- St's CSS engine doesn't support
     * it; matching the reference's blurred-glass look for real would need
     * a `Shell.BlurEffect`/Clutter effect applied programmatically, out of
     * scope for this fix (which is "the theme color doesn't reach the
     * screen at all", not "it isn't blurred").
     * @param {string} hex computed accent color, e.g. '#3584e4'
     * @param {boolean} isDark
     */
    applyTheme(hex, isDark) {
        const accentRgb = hexToRgb(hex);
        const style = isDark
            ? `background-color: rgba(7, 8, 10, 0.91); color: rgb(242, 243, 244); ` +
              `border: 1px solid rgba(255, 255, 255, 0.075); border-bottom-color: rgba(255, 255, 255, 0.024); ` +
              `box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.11), 0 9px 24px rgba(0, 0, 0, 0.25);`
            : `background-color: rgba(250, 249, 246, 0.89); color: rgb(41, 40, 37); ` +
              `border: 1px solid rgba(255, 255, 255, 0.8); ` +
              `box-shadow: inset 0 1px 0 #ffffff, 0 9px 25px rgba(57, 48, 37, 0.17);`;
        this._button.set_style(style);

        const panelStyle = isDark
            ? `background-color: rgba(7, 8, 10, 0.92); border-radius: 24px; ` +
              `border: 1px solid rgba(255, 255, 255, 0.07); box-shadow: 0 22px 48px rgba(0, 0, 0, 0.37);`
            : `background-color: rgba(250, 249, 246, 0.90); border-radius: 24px; ` +
              `border: 1px solid rgba(41, 40, 37, 0.07); box-shadow: 0 22px 48px rgba(57, 48, 37, 0.17);`;
        this._menu.box.set_style(panelStyle);
        // Everything inside the popup (QS tiles/sliders/footer, media and
        // notification cards) takes its light look from stylesheet.css's
        // `.dynamic-notch-light` descendant rules, so a live flip restyles
        // already-built actors without a rebuild.
        // The pill too, for its language badge.
        for (const actor of [this._menu.box, this._button]) {
            if (isDark)
                actor.remove_style_class_name('dynamic-notch-light');
            else
                actor.add_style_class_name('dynamic-notch-light');
        }

        setQsAccentRgb(accentRgb);
    }

    _reposition() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const [width] = this._actor.get_size();
        this._actor.set_position(
            Math.round(monitor.x + monitor.width / 2 - width / 2),
            monitor.y + ISLAND_MARGIN_TOP);
    }

    destroy() {
        global.stage.disconnect(this._stageWidthId);
        Main.panel.closeQuickSettings();
        this._menu.close();
        Main.panel.menuManager.removeMenu(this._menu);
        this._menu.destroy();
        Main.layoutManager.removeChrome(this._actor);
        this._actor.destroy();

        this._menu = null;
        this._button = null;
        this._actor = null;
        this._idleContent = null;
        // Not explicitly destroyed here — this._menu.destroy() above
        // already cascaded through every child of this._menu.box,
        // including whatever setQuickSettingsContent added.
        this._qsContent = null;
        this._settings = null;
    }
}
