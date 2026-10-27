// tests/theme.test.js
import {accentColorToHex, hexToRgb} from '../lib/theme.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(accentColorToHex('orange'), '#e66100', 'accentColorToHex orange');
assertEqual(accentColorToHex('blue'), '#3584e4', 'accentColorToHex blue');
assertEqual(accentColorToHex('not-a-real-color'), accentColorToHex('blue'),
    'accentColorToHex falls back to blue for an unknown name');

assertEqual(hexToRgb('#3584e4'), '53, 132, 228', 'hexToRgb GNOME blue');
assertEqual(hexToRgb('#000000'), '0, 0, 0', 'hexToRgb black');
assertEqual(hexToRgb('#ffffff'), '255, 255, 255', 'hexToRgb white');
