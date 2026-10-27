// tests/panelIndicatorProxy.test.js
import {isCoreRole} from '../lib/panelIndicatorProxy.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(isCoreRole('quickSettings'), true, 'isCoreRole: quickSettings');
assertEqual(isCoreRole('some-appindicator-id'), false, 'isCoreRole: unknown role is extra');
