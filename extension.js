import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class DynamicNotchExtension extends Extension {
    enable() {
        console.log('dynamic-notch: enabled');
    }

    disable() {
        console.log('dynamic-notch: disabled');
    }
}
