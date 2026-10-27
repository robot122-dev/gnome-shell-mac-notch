// lib/moduleLayout.js
/**
 * Default idle-row module order, matching extension.js's buildIdleRow()
 * pieces exactly: the clock label, the one flat bundle of core status
 * glyphs (network/volume/brightness/etc. — not independently splittable,
 * see Task 7's buildCoreStatusGlyphs()), the keyboard-layout glyph, and
 * the tray-indicator group.
 * @type {string[]}
 */
export const DEFAULT_MODULE_ORDER = ['clock', 'status-glyphs', 'keyboard', 'tray'];

/**
 * Pure function: reconciles a saved module order against the known set of
 * module ids. Saved modules keep their saved relative order; any known
 * module missing from saved (e.g. added in a later release) is appended at
 * the end once; any saved entry no longer known is dropped.
 * @param {string[]} saved
 * @param {string[]} [known]
 * @returns {string[]}
 */
export function mergeModuleOrder(saved, known = DEFAULT_MODULE_ORDER) {
    const merged = saved.filter(id => known.includes(id));
    for (const id of known) {
        if (!merged.includes(id))
            merged.push(id);
    }
    return merged;
}
