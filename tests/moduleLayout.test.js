// tests/moduleLayout.test.js
import {mergeModuleOrder} from '../lib/moduleLayout.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(mergeModuleOrder(['volume', 'clock'], ['clock', 'volume']),
    ['volume', 'clock'], 'mergeModuleOrder keeps saved order');
assertEqual(mergeModuleOrder(['clock'], ['clock', 'keyboard']),
    ['clock', 'keyboard'], 'mergeModuleOrder appends a newly-known module');
assertEqual(mergeModuleOrder(['clock', 'removed-module'], ['clock']),
    ['clock'], 'mergeModuleOrder drops a module no longer known');
