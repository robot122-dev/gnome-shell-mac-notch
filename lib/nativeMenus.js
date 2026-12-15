import St from 'gi://St';

import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/** Keep GNOME's existing shortcuts working with the panel hidden. */
export function attachNativeMenus(anchor, closeNotch) {
    const panel = Main.panel;
    const restore = [];
    for (const [role, toggleName, closeName] of [
        ['dateMenu', 'toggleCalendar', 'closeCalendar'],
        ['quickSettings', 'toggleQuickSettings', 'closeQuickSettings'],
    ]) {
        const originalToggle = panel[toggleName];
        const originalClose = panel[closeName];
        const toggle = () => {
            const indicator = panel.statusArea[role];
            if (indicator?.mapped)
                return originalToggle.call(panel);
            if (!indicator?.visible || !indicator.reactive)
                return;
            const menu = indicator.menu;
            if (menu.isOpen) {
                menu.close(PopupAnimation.FULL);
                return;
            }
            closeNotch();
            menu.open(PopupAnimation.FULL);
            if (menu.isOpen) {
                menu._boxPointer.setPosition(anchor, 0.5);
                menu.actor.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
            }
        };
        const close = () => {
            const indicator = panel.statusArea[role];
            if (indicator?.mapped)
                return originalClose.call(panel);
            indicator?.menu.close(PopupAnimation.FULL);
        };
        panel[toggleName] = toggle;
        panel[closeName] = close;
        restore.push(() => {
            const indicator = panel.statusArea[role];
            const menu = indicator?.menu;
            if (menu?._boxPointer._sourceActor === anchor) {
                menu.close(PopupAnimation.NONE);
                menu._boxPointer.setPosition(indicator, menu._arrowAlignment);
            }
            if (panel[toggleName] === toggle)
                panel[toggleName] = originalToggle;
            if (panel[closeName] === close)
                panel[closeName] = originalClose;
        });
    }
    return () => restore.forEach(callback => callback());
}
