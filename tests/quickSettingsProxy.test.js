// tests/quickSettingsProxy.test.js
import {classifyItem} from '../lib/quickSettingsProxy.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(classifyItem({has_menu: false, slider: undefined}), 'toggle', 'classifyItem toggle');
assertEqual(classifyItem({has_menu: false, slider: {}}), 'slider', 'classifyItem slider');
assertEqual(classifyItem({has_menu: true, slider: undefined}), 'menu-toggle', 'classifyItem menu-toggle');
