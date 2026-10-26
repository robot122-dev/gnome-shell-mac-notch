import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Notch} from './lib/notch.js';

export default class DynamicNotchExtension extends Extension {
    enable() {
        this._notch = new Notch(this.getSettings());
    }

    disable() {
        this._notch.destroy();
        this._notch = null;
    }
}
