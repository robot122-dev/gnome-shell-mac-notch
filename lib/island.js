import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getPointerWatcher} from 'resource:///org/gnome/shell/ui/pointerWatcher.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {ourGicon} from './icons.js';
import {attachNativeMenus} from './nativeMenus.js';
import {hexToRgb} from './theme.js';
import {setQsAccentRgb} from './quickSettingsProxy.js';

const EDGE_HALF_WIDTH = 76;
const DESKTOP_REVEAL_DELAY = 55;
const REVEAL_DELAY = 140;
const RETRACT_DELAY = 120;
const COMPACT_WIDTH = 148;
const COMPACT_HEIGHT = 21;
const PREVIEW_WIDTH = 264;
const PREVIEW_HEIGHT = 39;
const APP_WINDOW_TYPES = new Set([
    Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG,
    Meta.WindowType.UTILITY, Meta.WindowType.SPLASHSCREEN,
]);

/** The edge preview and its click-to-open activity panel. */
export class Island {
    constructor(onOpen, translate) {
        this._onOpen = onOpen;
        this._previewState = 'hidden';
        this._pointerTimeout = 0;
        this._desktopUpdateId = 0;
        this._desktopVisible = false;
        this._compositingHeld = false;
        this._actor = new St.Widget({
            style_class: 'dynamic-notch-island',
            clip_to_allocation: true,
            height: PREVIEW_HEIGHT,
        });
        this._button = new St.Button({
            style_class: 'dynamic-notch-trigger',
            accessible_name: translate('Open Dynamic Notch'),
            can_focus: true,
            clip_to_allocation: true,
            width: COMPACT_WIDTH,
            height: COMPACT_HEIGHT,
            translation_y: -PREVIEW_HEIGHT,
            opacity: 0,
            visible: false,
            reactive: false,
        });
        this._actor.add_child(this._button);

        const display = new St.Widget({layout_manager: new Clutter.BinLayout()});
        this._button.set_child(display);
        this._grip = new St.Widget({
            style_class: 'dynamic-notch-grip',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        display.add_child(this._grip);
        this._preview = new St.BoxLayout({
            style_class: 'dynamic-notch-preview',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            opacity: 0,
            translation_y: -3,
        });
        display.add_child(this._preview);
        this._clockSlot = new St.Bin({y_align: Clutter.ActorAlign.CENTER});
        this._preview.add_child(this._clockSlot);
        this._activityIcon = new St.Icon({icon_size: 15, visible: false});
        this._preview.add_child(this._activityIcon);
        this._activityLabel = new St.Label({
            style_class: 'dynamic-notch-preview-label',
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._activityLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._preview.add_child(this._activityLabel);

        // Native menus can still use the anchor in Activities. It has no
        // pixels or input, and must stay out of Clutter's drag target picking.
        this._anchor = new Clutter.Actor({width: 1, height: 0});
        this._focusProxy = new Clutter.Actor({width: 1, height: 1, visible: !Main.overview.visible});
        this._anchor.add_child(this._focusProxy);
        Main.uiGroup.add_child(this._anchor);
        Shell.util_set_hidden_from_pick(this._anchor, true);
        this._menu = new PopupMenu.PopupMenu(this._anchor, 0.5, St.Side.TOP);
        this._menu.actor.add_style_class_name('dynamic-notch-popup');
        this._menu.actor.hide();

        const header = new St.BoxLayout({style_class: 'dynamic-notch-header'});
        this._menu.box.add_child(header);
        this._statusSlot = new St.Bin({x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        header.add_child(this._statusSlot);
        const close = new St.Button({
            style_class: 'dynamic-notch-panel-button dynamic-notch-collapse',
            accessible_name: translate('Close Dynamic Notch'),
            child: new St.Icon({icon_name: 'go-up-symbolic', icon_size: 15}),
            can_focus: true,
            track_hover: true,
        });
        close.connect('clicked', () => this.close());
        header.add_child(close);

        this._cardSlot = new St.Bin({x_expand: true, visible: false});
        this._scroll = new St.ScrollView({
            style_class: 'dynamic-notch-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
        });
        this._menu.box.add_child(this._scroll);
        const body = new St.BoxLayout({style_class: 'dynamic-notch-body', vertical: true, x_expand: true});
        this._scroll.set_child(body);
        this._indicatorsSlot = new St.Bin({x_expand: true, visible: false});
        this._qsSlot = new St.Bin({x_expand: true});
        body.add_child(this._cardSlot);
        body.add_child(this._qsSlot);
        body.add_child(this._indicatorsSlot);
        const fullControls = new St.Button({
            style_class: 'dynamic-notch-native-controls',
            label: translate('Open GNOME Quick Settings'),
            x_align: Clutter.ActorAlign.START,
            can_focus: true,
            track_hover: true,
        });
        fullControls.connect('clicked', () => Main.panel.toggleQuickSettings());
        body.add_child(fullControls);

        const chrome = {affectsStruts: false, trackFullscreen: false};
        const xorg = Meta.is_wayland_compositor?.() === false;
        if (xorg)
            chrome.affectsInputRegion = false;
        Main.layoutManager.addTopChrome(this._actor, chrome);
        if (xorg)
            Main.layoutManager.trackChrome(this._button, {affectsInputRegion: true});
        Main.layoutManager.connectObject('monitors-changed', () => {
            this._reposition();
            this._queueDesktopUpdate();
            this._updatePointer();
        }, 'system-modal-opened', () => {
            this._cancelPointerTimeout();
            this._setPreviewState('hidden');
        }, this._actor);
        global.display.connectObject('restacked', () => {
            this._keepAboveWindows();
            this._queueDesktopUpdate();
        }, 'window-entered-monitor', () => this._queueDesktopUpdate(),
        'window-left-monitor', () => this._queueDesktopUpdate(), this._actor);
        global.window_manager.connectObject('map', () => this._queueDesktopUpdate(),
            'minimize', () => this._queueDesktopUpdate(), 'unminimize', () => this._queueDesktopUpdate(),
            'destroy', () => this._queueDesktopUpdate(), this._actor);
        global.workspace_manager.connectObject('active-workspace-changed', () => this._queueDesktopUpdate(), this._actor);
        global.stage.connectObject('notify::key-focus', () => this._queueDesktopUpdate(), this._actor);
        Main.uiGroup.add_child(this._menu.actor);
        Main.panel.menuManager.addMenu(this._menu);
        this._restoreNativeMenus = attachNativeMenus(this._anchor, () => this._menu.close(PopupAnimation.NONE));
        Main.ctrlAltTabManager.addGroup(this._actor, translate('Dynamic Notch'), 'preferences-system-symbolic', {
            proxy: this._focusProxy,
            focusCallback: () => this.open(),
        });
        Main.overview.connectObject('showing', () => {
            this._focusProxy.hide();
            this._cancelPointerTimeout();
            this._setPreviewState('hidden', 0);
            // DND uses PickMode.ALL, so disable the entire chrome actor rather
            // than leaving its empty bounds in front of the overview.
            this._actor.hide();
            this._menu.close(PopupAnimation.NONE);
        }, 'hidden', () => {
            this._focusProxy.show();
            this._actor.show();
            // The overview emits hidden before it releases its modal grab.
            this._cancelPointerTimeout();
            this._pointerTimeout = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._pointerTimeout = 0;
                this._syncDesktopVisibility();
                this._updatePointer();
                return GLib.SOURCE_REMOVE;
            });
        }, this._actor);
        this._button.connect('clicked', () => this.open());
        this._menu.connect('open-state-changed', (_menu, open) => {
            if (!open)
                this._updatePointer();
        });
        this._menu.actor.connect('notify::visible', () => {
            this._syncCompositing();
            if (!this._menu.actor.visible)
                this._updatePointer();
        });
        this._reposition();
        if (Main.overview.visible)
            this._actor.hide();
        this._pointerWatch = getPointerWatcher().addWatch(40, () => this._updatePointer());
        this._syncDesktopVisibility();
        this._updatePointer();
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

    get isShowingActivity() {
        return this._previewState === 'expanded' || this.isOpen;
    }

    open() {
        if (this.isOpen || Main.overview.visible)
            return;
        this._cancelPointerTimeout();
        this._onOpen();
        this._scroll.vadjustment.value = 0;
        this._menu.open(PopupAnimation.NONE);
        this._setPreviewState('hidden');

        const actor = this._menu.actor;
        actor.set_pivot_point(0.5, 0);
        actor.scale_x = 0.94;
        actor.scale_y = 0.84;
        actor.opacity = 0;
        actor.ease({
            scale_x: 1,
            scale_y: 1,
            opacity: 255,
            duration: 245,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });
        actor.grab_key_focus();
    }

    close() {
        this._menu.close(PopupAnimation.FULL);
    }

    setStatusContent(status, clock) {
        this._statusSlot.child?.destroy();
        status.x_expand = true;
        this._statusSlot.set_child(status);
        this._clockSlot.child?.destroy();
        this._clockSlot.set_child(clock);
        this._clockSlot.visible = !!clock;
        this._syncPreviewContent();
    }

    setQuickSettingsContent(section) {
        this._qsSlot.child?.destroy();
        section.x_expand = true;
        this._qsSlot.set_child(section);
    }

    setIndicatorContent(section) {
        this._indicatorsSlot.child?.destroy();
        this._indicatorsSlot.set_child(section);
        this._indicatorsSlot.visible = !!section;
    }

    setCard(card, activity, isNotification) {
        this._cardSlot.child?.destroy();
        if (card)
            card.x_expand = true;
        this._cardSlot.set_child(card);
        this._cardSlot.visible = !!card;
        this._activityLabel.text = activity;
        this._activityIcon.gicon = activity ? ourGicon(isNotification ? 'bell' : 'music') : null;
        this._syncPreviewContent();
    }

    applyTheme(hex) {
        setQsAccentRgb(hexToRgb(hex));
    }

    _syncPreviewContent() {
        const hasActivity = !!this._activityLabel.text;
        this._activityLabel.visible = hasActivity;
        this._activityIcon.visible = hasActivity;
        const hasPreviewContent = hasActivity || !!this._clockSlot.child;
        if (hasPreviewContent !== this._preview.visible) {
            this._preview.visible = hasPreviewContent;
            this._syncGrip(140);
        }
    }

    _queueDesktopUpdate() {
        if (this._desktopUpdateId)
            return;
        this._desktopUpdateId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._desktopUpdateId = 0;
            this._syncDesktopVisibility();
            return GLib.SOURCE_REMOVE;
        });
    }

    _syncDesktopVisibility() {
        const monitor = Main.layoutManager.primaryMonitor;
        const workspace = global.workspace_manager.get_active_workspace();
        const desktopVisible = !!monitor && !workspace.list_windows().some(window =>
            window.get_monitor() === monitor.index && APP_WINDOW_TYPES.has(window.get_window_type()) &&
            !window.skip_taskbar && !window.minimized && window.showing_on_its_workspace());
        if (desktopVisible !== this._desktopVisible) {
            this._desktopVisible = desktopVisible;
            this._cancelPointerTimeout();
            if (!desktopVisible && this._getPreviewState(false) === 'hidden')
                this._setPreviewState('hidden');
        }
        this._updatePointer();
    }

    _getPreviewState(keepExpanded = true) {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor || Main.overview.visible)
            return 'hidden';
        // GNOME holds a modal grab in NORMAL mode during workspace slides.
        // Keep the compact notch visible on the empty desktop during the slide.
        if (Main.modalCount > 0)
            return this._desktopVisible && Main.actionMode === Shell.ActionMode.NORMAL ? 'compact' : 'hidden';
        const [x, y, modifiers] = global.get_pointer();
        const distanceFromCenter = Math.abs(x - monitor.x - monitor.width / 2);
        const depth = y - monitor.y;
        const atEdge = depth === 0 && distanceFromCenter <= EDGE_HALF_WIDTH;
        const overCompact = this._desktopVisible && depth >= 0 && depth < COMPACT_HEIGHT &&
            distanceFromCenter <= COMPACT_WIDTH / 2;
        const overPreview = keepExpanded && this._previewState === 'expanded' &&
            depth >= 0 && depth < PREVIEW_HEIGHT + 9 && distanceFromCenter <= this._actor.width / 2 + 9;
        const dragging = modifiers & Clutter.ModifierType.BUTTON1_MASK;
        if (overPreview || (!dragging && (atEdge || overCompact)))
            return 'expanded';
        return this._desktopVisible ? 'compact' : 'hidden';
    }

    _updatePointer() {
        if (!this._pointerWatch || this.isOpen || this._menu.actor.visible)
            return;
        const state = this._getPreviewState();
        if (state === this._previewState) {
            this._cancelPointerTimeout();
            return;
        }
        if (state !== 'expanded' && this._previewState !== 'expanded') {
            this._cancelPointerTimeout();
            this._setPreviewState(state);
            return;
        }
        if (this._pointerTimeout)
            return;
        const revealDelay = this._desktopVisible ? DESKTOP_REVEAL_DELAY : REVEAL_DELAY;
        const delay = state === 'expanded' ? revealDelay : RETRACT_DELAY;
        this._pointerTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._pointerTimeout = 0;
            if (!this._menu.actor.visible && state === this._getPreviewState())
                this._setPreviewState(state);
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelPointerTimeout() {
        if (this._pointerTimeout) {
            GLib.Source.remove(this._pointerTimeout);
            this._pointerTimeout = 0;
        }
    }

    _setPreviewState(state, duration = state === 'expanded' ? 260 : 200) {
        if (this._previewState === state && duration > 0)
            return;
        this._previewState = state;
        const show = state !== 'hidden';
        const expanded = state === 'expanded';
        const width = expanded ? this._actor.width : Math.min(COMPACT_WIDTH, this._actor.width);
        const mode = expanded ? Clutter.AnimationMode.EASE_OUT_CUBIC : Clutter.AnimationMode.EASE_IN_OUT_CUBIC;
        this._button.remove_all_transitions();
        this._button.reactive = show;
        if (show) {
            this._button.show();
            this._syncCompositing();
        }
        this._button.ease({
            x: (this._actor.width - width) / 2,
            width,
            height: expanded ? PREVIEW_HEIGHT : COMPACT_HEIGHT,
            translation_y: show ? 0 : -PREVIEW_HEIGHT,
            opacity: show ? 255 : 0,
            duration,
            mode,
            onComplete: () => {
                if (this._previewState === 'hidden') {
                    this._button.hide();
                    this._syncCompositing();
                }
            },
        });
        this._preview.remove_all_transitions();
        this._preview.ease({
            opacity: expanded ? 255 : 0,
            translation_y: expanded ? 0 : -3,
            duration: expanded ? duration : Math.min(120, duration),
            mode,
        });
        this._syncGrip(Math.min(160, duration));
    }

    _syncGrip(duration) {
        this._grip.remove_all_transitions();
        this._grip.ease({
            opacity: this._previewState === 'expanded' && this._preview.visible ? 0 : 255,
            duration,
            mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
        });
    }

    _syncCompositing() {
        const needed = this._button.visible || this._menu.actor.visible;
        if (needed === this._compositingHeld)
            return;
        this._compositingHeld = needed;
        if (global.compositor?.disable_unredirect) {
            if (needed)
                global.compositor.disable_unredirect();
            else
                global.compositor.enable_unredirect();
        } else if (needed) {
            Meta.disable_unredirect_for_display(global.display);
        } else {
            Meta.enable_unredirect_for_display(global.display);
        }
    }

    _keepAboveWindows() {
        const siblings = Main.uiGroup.get_children();
        const notchIndex = siblings.indexOf(this._actor);
        const topWindowIndex = siblings.indexOf(global.top_window_group);
        if (notchIndex !== -1 && topWindowIndex > notchIndex)
            Main.uiGroup.set_child_above_sibling(this._actor, global.top_window_group);
    }

    _reposition() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const width = Math.min(PREVIEW_WIDTH, monitor.width);
        this._actor.width = width;
        this._button.remove_transition('x');
        this._button.remove_transition('width');
        this._button.width = this._previewState === 'expanded' ? width : Math.min(COMPACT_WIDTH, width);
        this._button.x = (width - this._button.width) / 2;
        this._actor.set_position(Math.round(monitor.x + (monitor.width - width) / 2), monitor.y);
        this._anchor.set_position(Math.floor(monitor.x + monitor.width / 2), monitor.y);
        this._scroll.set_style(`max-height: ${Math.max(80, monitor.height - 90)}px`);
    }

    destroy() {
        this._pointerWatch.remove();
        this._pointerWatch = null;
        this._cancelPointerTimeout();
        if (this._desktopUpdateId)
            GLib.Source.remove(this._desktopUpdateId);
        this._button.remove_all_transitions();
        this._button.hide();
        this._restoreNativeMenus();
        this._menu.close(PopupAnimation.NONE);
        this._syncCompositing();
        Main.panel.menuManager.removeMenu(this._menu);
        this._menu.destroy();
        Main.layoutManager.removeChrome(this._actor);
        this._actor.destroy();
        this._anchor.destroy();
    }
}
