// tests/icons.test.js
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {mapIcon, iconNameOf, ICON_MAP, ourGicon, bindMappedIcon} from '../lib/icons.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

const fileAt = rel => Gio.File.new_for_uri(GLib.Uri.resolve_relative(import.meta.url, rel, GLib.UriFlags.NONE));

// Cases come from icons/INVENTORY.md itself: a section-header row (`| **`) or
// the column-header row is skipped; `—` in "our icon" means pass-through.
const rows = new TextDecoder().decode(fileAt('../icons/INVENTORY.md').load_contents(null)[1])
    .split('\n')
    .filter(l => l.startsWith('|') && !l.startsWith('| **') && !l.startsWith('|---') && !l.startsWith('| real GNOME'))
    .map(l => l.split('|').slice(1, 3).map(c => c.trim()));

assertEqual(rows.length > 100, true, `parsed INVENTORY.md rows (${rows.length})`);
let mapped = 0;
for (const [real, ours] of rows) {
    assertEqual(mapIcon(real), ours === '—' ? null : ours, `mapIcon('${real}')`);
    if (ours !== '—')
        mapped++;
}
// The table in lib/icons.js has no row INVENTORY.md lacks.
assertEqual(ICON_MAP.length, mapped, 'ICON_MAP rows == mapped INVENTORY.md rows');
assertEqual(new Set(ICON_MAP.map(([real]) => real)).size, ICON_MAP.length, 'ICON_MAP has no duplicate names');

for (const ours of new Set(ICON_MAP.map(([, o]) => o)))
    assertEqual(fileAt(`../icons/dn-${ours}-symbolic.svg`).query_exists(null), true, `icons/dn-${ours}-symbolic.svg exists`);

assertEqual(mapIcon('totally-unknown-symbolic'), null, 'mapIcon unknown -> null');
assertEqual(mapIcon(null), null, 'mapIcon(null)');
assertEqual(mapIcon(undefined), null, 'mapIcon(undefined)');
assertEqual(mapIcon('toString'), null, 'mapIcon ignores Object.prototype names');

assertEqual(iconNameOf('foo', null), 'foo', 'iconNameOf icon-name');
assertEqual(iconNameOf('foo', new Gio.ThemedIcon({name: 'bar'})), 'foo', 'iconNameOf prefers icon-name');
assertEqual(iconNameOf(null, new Gio.ThemedIcon({name: 'bar'})), 'bar', 'iconNameOf themed gicon');
assertEqual(iconNameOf(null, new Gio.FileIcon({file: fileAt('../icons/dn-wifi-symbolic.svg')})), null,
    'iconNameOf FileIcon -> null');
assertEqual(iconNameOf(null, null), null, 'iconNameOf(null, null)');
assertEqual(iconNameOf(undefined, undefined), null, 'iconNameOf(undefined, undefined)');

// bindMappedIcon on plain stubs: the source captures the sync callback that
// connectObject would wire, the proxy is just the two properties it writes.
let syncFn = null, connectArgs = null;
const source = {
    icon_name: 'network-wired-symbolic', gicon: null,
    connectObject(...args) { connectArgs = args; syncFn = args[1]; },
};
const proxy = {icon_name: 'stale', gicon: new Gio.ThemedIcon({name: 'stale'})};
const step = (iconName, gicon, want, label) => {
    source.icon_name = iconName;
    source.gicon = gicon;
    syncFn();
    assertEqual(proxy.icon_name, want.icon_name, `${label}: icon_name`);
    assertEqual(proxy.gicon === want.gicon, true, `${label}: gicon`);
};
bindMappedIcon(source, proxy);
assertEqual(typeof syncFn, 'function', 'bindMappedIcon connects a sync callback');
// Both notifications, the same callback, and the proxy as the lifetime object.
assertEqual(connectArgs.length, 5, 'connectObject: two signals + lifetime object');
assertEqual(connectArgs[0], 'notify::icon-name', 'connectObject: notify::icon-name');
assertEqual(connectArgs[2], 'notify::gicon', 'connectObject: notify::gicon');
assertEqual(connectArgs[3], syncFn, 'connectObject: same sync for gicon');
assertEqual(connectArgs[4], proxy, 'connectObject: tied to the proxy');
assertEqual(proxy.icon_name, null, 'initial sync: icon_name cleared');
assertEqual(proxy.gicon === ourGicon('wired'), true, 'initial sync: mapped -> our gicon');
step('totally-unknown-symbolic', null, {icon_name: 'totally-unknown-symbolic', gicon: null}, 'unmapped name');
const fileIcon = new Gio.FileIcon({file: fileAt('../icons/dn-wifi-symbolic.svg')});
step(null, fileIcon, {icon_name: null, gicon: fileIcon}, 'unmapped FileIcon');
step(null, null, {icon_name: null, gicon: null}, 'null/null');
step(null, new Gio.ThemedIcon({name: 'bluetooth-active-symbolic'}), {icon_name: null, gicon: ourGicon('bluetooth')},
    'mapped themed gicon');
step('network-wireless-signal-good-symbolic', null, {icon_name: null, gicon: ourGicon('wifi-2')}, 'mapped name again');
