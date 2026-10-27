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

/**
 * @param {string} hex '#rrggbb'
 * @returns {string} 'r, g, b' (decimal), for building an rgba(...) string
 */
export function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return `${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}`;
}

// Current light/dark state, set once per ThemeWatcher callback (via
// Island.applyTheme()) and read by any module that needs to pick a light-
// or dark-appropriate overlay color for a chrome surface applyTheme()
// doesn't itself reach directly -- e.g. the media card, rebuilt fresh by
// lib/notch.js on every track change, long after applyTheme() last ran.
// Same cross-module pattern as lib/quickSettingsProxy.js's own
// _qsAccentRgb; defaults dark, matching every surface's own static
// stylesheet fallback.
let _isDark = true;

export function setThemeIsDark(isDark) {
    _isDark = isDark;
}

export function themeIsDark() {
    return _isDark;
}

export class ThemeWatcher {
    constructor(onChange) {
        this._onChange = onChange;
        this._settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        // accent-color is absent before GNOME 47; reading a missing key throws
        this._hasAccentColor = this._settings.settings_schema.has_key('accent-color');
        this._handlers = [];
        if (this._hasAccentColor)
            this._handlers.push(this._settings.connect('changed::accent-color', () => this._emit()));
        this._handlers.push(this._settings.connect('changed::color-scheme', () => this._emit()));
        this._emit();
    }

    _emit() {
        const accent = this._hasAccentColor ? this._settings.get_string('accent-color') : 'blue';
        const hex = accentColorToHex(accent);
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
