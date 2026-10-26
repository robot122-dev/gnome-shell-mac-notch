// tests/formatting.test.js
import {formatTime, normalizeMetadata} from '../lib/formatting.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(formatTime(0), '0:00', 'formatTime zero');
assertEqual(formatTime(83000), '1:23', 'formatTime 83s');
assertEqual(formatTime(3661000), '61:01', 'formatTime over an hour stays minutes:seconds');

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
