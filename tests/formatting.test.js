// tests/formatting.test.js
import {normalizeMetadata} from '../lib/formatting.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(
    normalizeMetadata({'xesam:title': {unpack: () => 'Song'}, 'xesam:artist': {unpack: () => ['A', 'B']}, 'mpris:artUrl': {unpack: () => 'file:///a.png'}}),
    {title: 'Song', artist: 'A, B', artUrl: 'file:///a.png'},
    'normalizeMetadata full'
);
assertEqual(
    normalizeMetadata({}),
    {title: 'Unknown', artist: '', artUrl: null},
    'normalizeMetadata empty'
);
