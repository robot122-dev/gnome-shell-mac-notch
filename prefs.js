import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class DynamicNotchPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup();

        const rows = [
            ['media-enabled', 'Media'],
            ['hud-enabled', 'HUD (volume and brightness)'],
            ['notifications-enabled', 'Notifications'],
            ['suppress-banners', 'Suppress default banners'],
        ];

        for (const [key, title] of rows) {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        }

        page.add(group);
        window.add(page);
    }
}
