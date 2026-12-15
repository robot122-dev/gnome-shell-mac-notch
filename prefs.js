import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {DEFAULT_MODULE_ORDER, mergeModuleOrder} from './lib/moduleLayout.js';

const MODULE_LABELS = {
    'clock': 'Clock',
    'status-glyphs': 'Status icons',
    'keyboard': 'Keyboard layout',
    'tray': 'Tray icons',
};

export default class DynamicNotchPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup();

        const rows = [
            ['media-enabled', 'Media'],
            ['notifications-enabled', 'Notifications'],
            ['suppress-banners', 'Use the notch for banners when visible'],
        ];

        for (const [key, title] of rows) {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        }

        page.add(group);

        const layoutGroup = new Adw.PreferencesGroup({title: 'Status row layout'});
        this._buildLayoutRows(settings, layoutGroup);
        page.add(layoutGroup);

        window.add(page);
    }

    /**
     * One Adw.ActionRow per known module: up/down buttons swap the module's
     * position in the `module-order` array, and a switch toggles the
     * module's membership in the separate `hidden-modules` array. Rows are
     * rebuilt from scratch on every change (simplest correct way to keep
     * button sensitivity/order in sync, and this list is tiny).
     * @param {Gio.Settings} settings
     * @param {Adw.PreferencesGroup} group
     */
    _buildLayoutRows(settings, group) {
        const rebuild = () => {
            // Adw.PreferencesGroup has no bulk-clear API; remove() each
            // row we previously added.
            for (const row of this._layoutRows ?? [])
                group.remove(row);
            this._layoutRows = [];

            const order = mergeModuleOrder(settings.get_strv('module-order'), DEFAULT_MODULE_ORDER);
            const hidden = settings.get_strv('hidden-modules');

            order.forEach((id, index) => {
                const row = new Adw.ActionRow({title: MODULE_LABELS[id] ?? id});

                const upButton = new Gtk.Button({
                    icon_name: 'go-up-symbolic',
                    valign: Gtk.Align.CENTER,
                    sensitive: index > 0,
                });
                upButton.connect('clicked', () => {
                    const newOrder = [...order];
                    [newOrder[index - 1], newOrder[index]] = [newOrder[index], newOrder[index - 1]];
                    settings.set_strv('module-order', newOrder);
                });

                const downButton = new Gtk.Button({
                    icon_name: 'go-down-symbolic',
                    valign: Gtk.Align.CENTER,
                    sensitive: index < order.length - 1,
                });
                downButton.connect('clicked', () => {
                    const newOrder = [...order];
                    [newOrder[index], newOrder[index + 1]] = [newOrder[index + 1], newOrder[index]];
                    settings.set_strv('module-order', newOrder);
                });

                const visibleSwitch = new Gtk.Switch({
                    active: !hidden.includes(id),
                    valign: Gtk.Align.CENTER,
                });
                visibleSwitch.connect('notify::active', () => {
                    const currentHidden = settings.get_strv('hidden-modules');
                    const next = visibleSwitch.active
                        ? currentHidden.filter(hiddenId => hiddenId !== id)
                        : [...currentHidden, id];
                    settings.set_strv('hidden-modules', next);
                });

                row.add_suffix(upButton);
                row.add_suffix(downButton);
                row.add_suffix(visibleSwitch);
                group.add(row);
                this._layoutRows.push(row);
            });
        };

        this._layoutRows = [];
        rebuild();
        settings.connect('changed::module-order', rebuild);
        settings.connect('changed::hidden-modules', rebuild);
    }
}
