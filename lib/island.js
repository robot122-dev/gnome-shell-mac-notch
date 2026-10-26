import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const ISLAND_MARGIN_TOP = 8;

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
        Main.uiGroup.add_child(this._menu.actor);
        this._menu.actor.hide();
        Main.panel.menuManager.addMenu(this._menu);

        this._button.connect('enter-event', () => this.open());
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

    open() {
        if (!this._menu.isOpen)
            this._menu.open();
    }

    close() {
        this._menu.close();
    }

    toggle() {
        this._menu.toggle();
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
     * @param {string} hex computed background/accent color, e.g. '#1e1e2e'
     * @param {boolean} isDark
     */
    applyTheme(hex, isDark) {
        this._actor.set_style(
            `background-color: ${hex}; color: ${isDark ? '#ffffff' : '#000000'};`);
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
        this._settings = null;
    }
}
