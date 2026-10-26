// tests/quickSettingsProxy.test.js
import {isSimpleToggle} from '../lib/quickSettingsProxy.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(isSimpleToggle({has_menu: false, slider: undefined}), true,
    'isSimpleToggle: plain toggle');
assertEqual(isSimpleToggle({has_menu: true, slider: undefined}), false,
    'isSimpleToggle: menu toggle excluded');
assertEqual(isSimpleToggle({has_menu: false, slider: {}}), false,
    'isSimpleToggle: slider excluded');
