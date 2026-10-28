// tests/icons.test.js
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {mapIcon, iconNameOf, ICON_MAP} from '../lib/icons.js';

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
