// lib/theme.js
import Gio from 'gi://Gio';

const ACCENT_HEX = {
    blue: '#3584e4',
    teal: '#2190a4',
    green: '#3a944a',
    yellow: '#c88800',
    orange: '#e66100',
    red: '#e62d42',
    pink: '#d56199',
    purple: '#9141ac',
    slate: '#6f8396',
};

export function accentColorToHex(name) {
    return ACCENT_HEX[name] ?? ACCENT_HEX.blue;
}

export class ThemeWatcher {
    constructor(onChange) {
        this._onChange = onChange;
        this._settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._handlers = [
            this._settings.connect('changed::accent-color', () => this._emit()),
            this._settings.connect('changed::color-scheme', () => this._emit()),
        ];
        this._emit();
    }

    _emit() {
        const hex = accentColorToHex(this._settings.get_string('accent-color'));
        const isDark = this._settings.get_string('color-scheme') === 'prefer-dark';
        this._onChange(hex, isDark);
    }

    destroy() {
        for (const id of this._handlers)
            this._settings.disconnect(id);
        this._handlers = [];
        this._settings = null;
    }
}
