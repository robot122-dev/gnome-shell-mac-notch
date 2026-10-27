// tests/quickSettingsProxy.test.js
import {classifyItem, pickLayout} from '../lib/quickSettingsProxy.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(classifyItem({has_menu: false, slider: undefined}), 'toggle', 'classifyItem toggle');
assertEqual(classifyItem({has_menu: false, slider: {}}), 'slider', 'classifyItem slider');
assertEqual(classifyItem({has_menu: true, slider: undefined}), 'menu-toggle', 'classifyItem menu-toggle');

const toggle = (title, visible = true) => ({title, visible, has_menu: false, slider: undefined});
const menu = (title, visible = true) => ({title, visible, has_menu: true, slider: undefined});
const slider = (title, visible = true) => ({title, visible, has_menu: false, slider: {}});
const titles = list => list.map(i => i.title);

let layout = pickLayout([toggle('Dark'), toggle('Airplane', false), slider('Volume'), slider('Mic', false)]);
assertEqual(titles(layout.toggles), ['Dark'], 'pickLayout skips an invisible toggle');
assertEqual(titles(layout.sliders), ['Volume'], 'pickLayout routes sliders, skips an invisible one');

layout = pickLayout([menu('Wired', false), menu('VPN'), menu('Power Mode')]);
assertEqual(layout.hero?.title, 'VPN', 'pickLayout hero is the first VISIBLE menu toggle');
assertEqual(titles(layout.menuToggles), ['Power Mode'], 'pickLayout rest of the menu toggles');

layout = pickLayout([{visible: true, has_menu: false}, {has_menu: false}, toggle('Night Light')]);
assertEqual(titles(layout.toggles), ['Night Light'], 'pickLayout skips untitled SystemItem/spacer');

layout = pickLayout([toggle('Dark'), slider('Volume')]);
assertEqual(layout.hero, null, 'pickLayout no menu toggles -> no hero');
assertEqual(layout.menuToggles, [], 'pickLayout no menu toggles -> empty menu row');
