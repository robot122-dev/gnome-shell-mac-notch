import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

/**
 * Pill button in the top-bar center box, with a popup menu that shows
 * whatever content the current state provides. Idle has nothing to show,
 * so the pill does nothing when clicked/hovered in that state.
 */
export class Notch {
    constructor(settings) {
        this._settings = settings;
        this._state = 'idle';
        this._content = null;

        this._button = new St.Button({
            style_class: 'dynamic-notch-pill',
            reactive: true,
            can_focus: true,
            track_hover: true,
        });
        Main.panel._centerBox.insert_child_at_index(this._button, 0);

        this._menu = new PopupMenu.PopupMenu(this._button, 0.5, St.Side.TOP);
        this._menu.actor.add_style_class_name('panel-menu');
        Main.uiGroup.add_child(this._menu.actor);
        this._menu.actor.hide();
        Main.panel.menuManager.addMenu(this._menu);

        const onActivate = () => {
            if (this._state === 'idle')
                return;
            this._menu.toggle();
        };
        this._button.connect('clicked', onActivate);
        this._button.connect('enter-event', onActivate);
    }

    /**
     * @param {'idle'|'media'|'notification'} state
     * @param {Clutter.Actor} [content] actor to show in the popup menu;
     *   ignored for 'idle'. The menu takes ownership and destroys it when
     *   replaced or cleared.
     */
    setState(state, content = null) {
        this._state = state;

        if (this._content) {
            this._content.destroy();
            this._content = null;
        }

        if (state === 'idle') {
            this._menu.close();
            return;
        }

        if (content) {
            this._content = content;
            this._menu.box.add_child(content);
        }
    }

    destroy() {
        this._menu.close();
        Main.panel.menuManager.removeMenu(this._menu);
        this._menu.destroy();
        this._button.destroy();

        this._menu = null;
        this._button = null;
        this._content = null;
        this._settings = null;
    }
}
