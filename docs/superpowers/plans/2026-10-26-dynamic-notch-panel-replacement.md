# Dynamic Notch — Panel Replacement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the stock GNOME top panel with a single floating, theme-aware "island" that shows the clock/status at rest and expands, on hover or click, into a freely laid-out surface holding the existing media/notification cards plus a fully custom-skinned Quick Settings (network, volume, VPN, power profile, night light, dark style, screen recording, lock, power, keyboard layout, app-tray icons) — all driven by GNOME's real, unmodified system logic.

**Architecture:** A new `Island` owns the floating top-level actor (`Main.layoutManager.addChrome`, `trackFullscreen: true`) and replaces the pill's current home in `Main.panel._centerBox`; the existing `Notch` state machine (already fixed this session) is adapted to open/close through `Island` instead of building its own button+menu. A new proxy-and-bind layer (`lib/quickSettingsProxy.js`, `lib/panelIndicatorProxy.js`) builds custom-styled widgets that forward activation to, and mirror state from, GNOME's real Quick Settings/keyboard/app-tray actors — found and verified by extracting and reading GNOME Shell 46.0's actual installed source (`gresource extract` from `/usr/lib/gnome-shell/libshell-14.so`) rather than guessed from memory. `lib/theme.js` reads the system accent-color/color-scheme and applies it live. `prefs.js` gains a reorderable module list.

**Tech Stack:** GJS (GNOME Shell 46 extension API, ESM imports), St/Clutter, GObject property bindings, Adwaita/GTK4 (`prefs.js`), plain-`gjs` test scripts (existing `tests/*.test.js` pattern, no framework).

**Spec:** `docs/superpowers/specs/2026-10-26-dynamic-notch-panel-replacement-design.md` (and the original `docs/superpowers/specs/2026-10-26-dynamic-notch-design.md` it extends).

> **Environment note (added when this plan was committed):** This plan, including its "Verified GNOME Shell 46.0 internals" section and every "Step: Verify in nested session", was authored and checked in a session that had a real GNOME Shell 46 install available (`gnome-shell`, `gjs`, `/usr/lib/gnome-shell/libshell-14.so`). The cloud container this file was committed from has none of those — no `gnome-shell`, no `gjs`, no `gresource`-extractable shell library. Any agent executing this plan from a container without those tools cannot perform the live/nested-session verification steps or re-extract/re-check the internals section, and must say so rather than marking those steps done.

## Global Constraints

- GNOME Shell 46.0 GJS (ESM imports, `extension.js` default export class). `metadata.json` `shell-version`: `["46"]` (unchanged).
- No live-session GNOME Shell restart during iterative development. Test exclusively in a nested shell: `dbus-run-session -- gnome-shell --nested --wayland`. A real-shell restart happens once at the very end, only with the human partner's explicit go-ahead.
- Must not reimplement NetworkManager / UPower / power-profiles-daemon / color-manager / input-source logic — all Quick Settings, keyboard-layout, and app-tray behavior must go through proxy-and-bind onto GNOME's real, already-running widgets (verified API below), never new D-Bus/GSettings logic duplicating what they already do.
- Must not reparent any real GNOME/third-party widget out of its original actor-tree parent. Proxy-and-bind only: forward activation (`.emit('clicked')` / set `.slider.value`), mirror state (`bind_property` / `notify::` signals).
- `enable()`/`disable()` must be fully reversible: `Main.panel.show()` restores the stock panel exactly; `Main.layoutManager.removeChrome()` and all signal handlers/bindings must be torn down; nothing left stranded if the extension crashes mid-session (no reparenting means nothing can be left stranded — the real widgets never left their original parents).
- Pure logic (color mapping, module-order merging) lives in plain-GJS-testable files, same pattern as `lib/formatting.js` / `tests/formatting.test.js` — run via `gjs tests/<name>.test.js`, no framework.

## Review Focus

- Extension disabled (or crashes) while a proxied Quick Settings flyout (e.g. the network picker opened via our Wi-Fi tile) is open — the real flyout must close cleanly and the stock panel must still restore, since nothing was ever reparented (Task 4 teardown test).
- Machine has only one input source configured, so `Main.panel.statusArea.keyboard` is `undefined` — the idle row must render fine without a keyboard glyph, not throw (Task 7).
- GNOME ships a future accent-color name our hex map doesn't know — `accentColorToHex()` must return a sane fallback, not throw or return `undefined` (Task 2).
- A fullscreen window is on a different monitor than the island's — the island must stay visible (Task 3's `trackFullscreen` is per-monitor by GNOME's own doc comment in `layout.js`; verify, don't just assume the comment is accurate).
- Clicking a proxied toggle twice quickly (e.g. double-click Wi-Fi) must not desync our tile's visual state from the real toggle — since the proxy never tracks its own `checked` state and only mirrors the real widget's via `bind_property`, this should hold structurally; Task 5 adds a test confirming the binding, not the click-forwarding, is what decides the tile's displayed state.

## Verified GNOME Shell 46.0 internals (read this before Tasks 3–7)

Found by extracting the real installed source this session (`gresource extract /usr/lib/gnome-shell/libshell-14.so /org/gnome/shell/ui/<file>`) — not guessed. Re-extract and re-check if the machine's GNOME Shell version ever changes.

- `Main.panel` is the panel actor (`class Panel extends St.Widget` in `ui/panel.js`) — no more `.actor` indirection. Hide/show: `Main.panel.hide()` / `Main.panel.show()`.
- `Main.layoutManager.addChrome(actor, params)` / `.removeChrome(actor)` (`ui/layout.js`). `params`: `{affectsInputRegion, affectsStruts, trackFullscreen}`. `trackFullscreen: true` hides the actor automatically whenever there's a fullscreen window "on the same monitor" (doc comment, `ui/layout.js` around `addChrome`) and shows it again otherwise — this is the whole fullscreen-auto-hide feature, no custom code needed.
- `Main.panel.statusArea.quickSettings` is the real `QuickSettingsMenu` indicator (`ui/panel.js` role map: `'quickSettings': QuickSettings`). Its popup content lives at `.menu._grid` (`ui/quickSettings.js`), an `St.Widget` whose children are every current toggle/slider actor, added via `addItem(item, colSpan)` → `this._grid.add_child(item)`. Enumerate with `Main.panel.statusArea.quickSettings.menu._grid.get_children()`.
- Those children are instances of (`ui/quickSettings.js`):
  - `QuickToggle extends QuickSettingsItem extends St.Button` — simple on/off toggle (dark style, night light, screen-recording item, lock, power, settings-shortcut). Bindable GObject properties: `checked` (native `St.Button`), `title`, `subtitle`, `gicon`/`icon-name`. Forward a click with `realItem.emit('clicked')` — confirmed pattern in `ui/status/darkMode.js`: `this.connect('clicked', () => this._toggleMode())`.
  - `QuickMenuToggle extends QuickToggle` — same as above, plus `has-menu`/`.menu` (its own `QuickToggleMenu` popup, e.g. the Wi-Fi network list, VPN list, or power-profile picker). Used by `NMToggle` (`ui/status/network.js`) and `PowerProfilesToggle` (`ui/status/powerProfiles.js`).
  - `QuickSlider extends QuickSettingsItem` — has `.slider` (a `Slider` actor, `value` GObject property 0..1, `notify::value` signal) and `.menu` for its own flyout. Used by the volume toggle (`ui/status/volume.js`, `class StreamSlider extends QuickSlider`, reads/writes `this.slider.value`).
- `Main.panel.statusArea.keyboard` is GNOME's own `InputSourceIndicator extends PanelMenu.Button` (`ui/status/keyboard.js`, role map `'keyboard': InputSourceIndicator`) — use this, not the third-party `g3kb-switch` extension, for the keyboard-layout glyph. It is `undefined` when only one input source is configured (Review Focus).
- `Main.panel.closeQuickSettings()` exists (used internally, e.g. by `PowerToggle` in `ui/status/system.js`) — call it during `Island` teardown so a still-open real flyout doesn't linger detached from a visible anchor.
- App-tray icons (`ubuntu-appindicators`) and any other third-party panel indicator register into `Main.panel.statusArea` under their own role key, same as the core ones above — there's no separate registry to query for "just the extras"; Task 7 treats any `Main.panel.statusArea` entry whose key isn't in a known core allowlist (`quickSettings`, `dateMenu`, `keyboard`, `activities`, `appMenu`) as a generic tray icon to proxy.
- GNOME's own CSS engine (`St`) does not support `@keyframes` / CSS custom properties (`var()`) the way browsers do. "Theme-aware color" means computing a hex string in JS and calling `actor.set_style(...)`, not a CSS variable. "Bounce" animation means `actor.ease({...})` with an overshoot `Clutter.AnimationMode` (e.g. `EASE_OUT_BACK`), not a CSS transition — same mechanism the existing `.dynamic-notch-pill`'s `transition: width 200ms ease-out` CSS line doesn't actually drive today (St does support the CSS `transition` property for a few animatable properties, but not an elastic/overshoot curve — that needs `ease()` in JS).

---

## Task 1: Commit the already-fixed show/hide bug

**Files:**
- Modify: `lib/notch.js` (already edited this session, uncommitted)

- [ ] **Step 1: Review the diff**

Run: `git diff lib/notch.js`
Expected: shows `setState()` now calling `this._menu.open()` when there's content, and the `enter-event` hover-toggle removed in favor of a `clicked`-only handler guarded by `this._state !== 'idle'`.

- [ ] **Step 2: Commit**

```bash
git add lib/notch.js
git commit -m "fix: auto-open the notch menu when content arrives instead of relying on hover"
```

---

## Task 2: Theme — accent color + light/dark

**Files:**
- Create: `lib/theme.js`
- Test: `tests/theme.test.js`

**Interfaces:**
- Produces: `accentColorToHex(name: string): string` (pure, exported). `class ThemeWatcher { constructor(onChange: (hex: string, isDark: boolean) => void); destroy(): void }` — `onChange` fires once immediately (current values) and again on every `changed::accent-color` / `changed::color-scheme` from `org.gnome.desktop.interface`.

- [ ] **Step 1: Write the failing test for `accentColorToHex`**

```javascript
// tests/theme.test.js
import {accentColorToHex} from '../lib/theme.js';

assertEqual(accentColorToHex('orange'), '#e66100', 'accentColorToHex orange');
assertEqual(accentColorToHex('blue'), '#3584e4', 'accentColorToHex blue');
assertEqual(accentColorToHex('not-a-real-color'), accentColorToHex('blue'),
    'accentColorToHex falls back to blue for an unknown name');
```

Use GNOME's own published accent palette (`libadwaita`'s `AdwAccentColor` values) for the hex values other than the two asserted above — look them up rather than guessing; `blue` is the documented GNOME default and is the fallback's target value by construction.

- [ ] **Step 2: Run test to verify it fails**

Run: `gjs tests/theme.test.js`
Expected: FAIL (`accentColorToHex` not defined)

- [ ] **Step 3: Implement `accentColorToHex` in `lib/theme.js`**

A plain lookup object keyed by GNOME's accent-color names (`blue`, `teal`, `green`, `yellow`, `orange`, `red`, `pink`, `purple`, `slate` — the full `org.gnome.desktop.interface` `accent-color` enum), falling back to the `blue` entry for an unrecognized key. No GNOME Shell UI imports in this part of the file (keep it plain-gjs-testable, same split as `lib/formatting.js`).

- [ ] **Step 4: Run test to verify it passes**

Run: `gjs tests/theme.test.js`
Expected: PASS

- [ ] **Step 5: Implement `ThemeWatcher` in the same file**

Reads `new Gio.Settings({schema_id: 'org.gnome.desktop.interface'})`, `get_string('accent-color')` → `accentColorToHex()`, `get_string('color-scheme') === 'prefer-dark'` → `isDark`. Connects `changed::accent-color` and `changed::color-scheme`, calling `onChange` on each. `destroy()` disconnects both and drops the settings reference (same "disconnect-on-destroy" pattern as `DarkModeToggle` in the extracted `ui/status/darkMode.js` — disconnect handlers, not necessarily call `run_dispose()`).

- [ ] **Step 6: Commit**

```bash
git add lib/theme.js tests/theme.test.js
git commit -m "feat: read system accent color and light/dark style"
```

---

## Task 3: Island — floating top-level container

**Files:**
- Create: `lib/island.js`
- Modify: `stylesheet.css` (add `.dynamic-notch-island`, `.dynamic-notch-idle-row` rules; keep existing `.dynamic-notch-pill`/card rules for Task 4 to repoint)

**Interfaces:**
- Produces: `class Island { constructor(settings); get menu(); get button(); open(): void; close(): void; toggle(): void; get isOpen(): boolean; setIdleContent(actor: Clutter.Actor): void; applyTheme(hex: string, isDark: boolean): void; destroy(): void }`. `menu` exposes the same shape `Notch` already uses today (`.box.add_child()`, `.open()`, `.close()`, `.isOpen`), so Task 4's `Notch` changes are a small reparenting of what it talks to, not a rewrite of its state machine.
- Consumes: nothing from earlier tasks (Task 2's `ThemeWatcher` is wired in by `extension.js` in Task 4, not imported here).

- [ ] **Step 1: Build the island actor and register it as chrome**

In the constructor: create the top-level `St.Widget` (`style_class: 'dynamic-notch-island'`), `Main.layoutManager.addChrome(this._actor, {affectsStruts: false, trackFullscreen: true})`. Position it top-center with a margin from the screen's top edge (mockup "Option B" — pick a margin/radius consistent with the stylesheet constants already used, e.g. a new `--dynamic-notch-island-margin-top` convention isn't needed; a literal pixel constant in `lib/island.js`, same style as the existing `PROGRESS_BAR_WIDTH` constant in `lib/notch.js`, is enough). Re-center on `global.stage`'s `'notify::width'` (monitor/resolution changes).

- [ ] **Step 2: Build the button + popup menu the same way `Notch`'s constructor does today**

Move the `St.Button` + `PopupMenu.PopupMenu` + `Main.panel.menuManager.addMenu()` construction here verbatim from the current `lib/notch.js` constructor (same style classes, same `0.5, St.Side.TOP` alignment), parented to the new island actor instead of `Main.panel._centerBox`. The click/hover handler moves here too, and changes behavior: Quick Settings content (Tasks 5–7) means the menu is never truly "empty" once this project is done, so `Island` itself decides open/close, independent of whatever ephemeral state `Notch` is in — `this._button.connect('enter-event', () => this.open())` (idempotent — a no-op if already open; hover never closes it) and `this._button.connect('clicked', () => this.toggle())` (manual open/close). No `Notch`/state check here at all — that guard moves out of this file entirely, superseding Task 1's commit for this one piece (Task 1 was correct for the narrower scope it fixed in the moment; this project widens that scope, and this is the task that catches up). Closing on mouse-leave or on click-outside is intentionally not added here — click-outside-to-close is already native `PopupMenu` behavior, and adding hover-intent-based auto-close on top would be new complexity for a behavior nobody asked for (YAGNI call, flag if this reads wrong once it's running).

- [ ] **Step 3: Implement `setIdleContent` / `applyTheme` / `destroy`**

`setIdleContent(actor)` replaces whatever's shown in the idle row (destroys the previous one, same ownership pattern as `Notch.setState`'s `this._content.destroy()`). `applyTheme(hex, isDark)` calls `this._actor.set_style(...)` with the computed background/accent values (see "Verified internals" above — no CSS `var()`). `destroy()` calls `Main.panel.closeQuickSettings()` (defensive — nothing of ours should have opened it yet at this point in the project, but harmless and cheap insurance once Task 5 exists), `this._menu.close()`, `Main.panel.menuManager.removeMenu(this._menu)`, `this._menu.destroy()`, `Main.layoutManager.removeChrome(this._actor)`, `this._actor.destroy()`.

- [ ] **Step 4: Load in the nested test shell and verify manually**

Run: `dbus-run-session -- gnome-shell --nested --wayland` (per the project-wide constraint — do not restart the live shell for this). Temporarily wire `Island` into `extension.js` in place of `Notch`'s own button/menu construction (this wiring becomes permanent in Task 4; doing it here first is how Task 3's deliverable becomes checkable at all). Expected: a small rounded pill floats below the top screen edge, with a gap, where the island was positioned; GNOME's own stock panel is still visible underneath (unchanged until Task 4) — confirms the chrome/`addChrome` mechanics work in isolation before the panel gets hidden.

- [ ] **Step 5: Commit**

```bash
git add lib/island.js stylesheet.css
git commit -m "feat: add floating island container via layoutManager chrome"
```

---

## Task 4: Wire Island into Notch + hide the stock panel

**Files:**
- Modify: `lib/notch.js` (constructor takes an `Island` instead of building its own button/menu; everything else — `setState`, `onMediaChanged`, `onNotificationAdded`, the notification queue — is unchanged)
- Modify: `extension.js` (`enable()` hides `Main.panel` and constructs `Island`/`Notch` together; `disable()` reverses in the opposite order)

**Interfaces:**
- Consumes: `Island` from Task 3 (`new Island(settings)`, `.menu`, `.button`, `.destroy()`).
- Produces: `class Notch { constructor(island: Island, settings) }` — same public methods as today (`setMediaSource`, `onMediaChanged`, `onNotificationAdded`, `clearNotifications`, `setState`, `destroy`), signatures unchanged, so `extension.js`'s existing call sites for all of those keep working untouched.

- [ ] **Step 1: Change `Notch`'s constructor**

Replace the body that builds `this._button`/`this._menu` with: `this._island = island; this._button = island.button; this._menu = island.menu;`. Everything downstream in the file already only touches `this._button`/`this._menu`, so no further changes to most of the file are needed (verifies the Task-3 interface match) — except `setState()`, Step 2 below.

- [ ] **Step 2: Stop `setState('idle')` from force-closing the menu**

Today, `setState('idle')` calls `this._menu.close()` unconditionally. Now that the menu can legitimately be open just to show Quick Settings (Task 3's hover-to-open, with no ephemeral card involved), a notification's 6-second timeout expiring (→ `setState('idle')`) must not slam the menu shut if the human partner has it open to adjust a toggle. Change the `state === 'idle'` branch to remove/destroy the ephemeral content (already does this a few lines above, via `this._content.destroy()`) and simply `return` — no `this._menu.close()` call. Closing only ever happens via `Island`'s own click-to-toggle/click-outside now, never as a side effect of content going away.

- [ ] **Step 3: Update `Notch.destroy()`**

Remove the lines that destroyed `this._button`/`this._menu` directly (the `Island` instance now owns that lifecycle; `extension.js` destroys the `Island` separately, after `Notch`).

- [ ] **Step 4: Update `extension.js`'s `enable()`**

Order: `Main.panel.hide()`, then `this._island = new Island(settings)`, then `this._notch = new Notch(this._island, settings)`, then `this._themeWatcher = new ThemeWatcher((hex, isDark) => this._island.applyTheme(hex, isDark))` (Task 2's class, wired for the first time here — nothing before this task called it), then the existing `_syncMedia()`/`_syncNotifications()` calls unchanged.

- [ ] **Step 5: Update `extension.js`'s `disable()`**

Reverse order: `this._themeWatcher.destroy()`, existing teardown (`_destroyMedia`/`_destroyNotifications`), `this._notch.destroy()`, `this._island.destroy()`, `Main.panel.show()` last (so the stock panel only reappears once everything of ours is gone).

- [ ] **Step 6: Regression-check the existing media/notification behavior in the nested shell**

Run: `dbus-run-session -- gnome-shell --nested --wayland`, enable the extension there. Expected, matching the already-fixed behavior from this session's bug fix, plus this task's widened scope: (a) idle → nothing shown, but hovering the island still opens it (now showing only the idle clock/glyphs — Quick Settings content lands in Tasks 5–7, so the box may look sparse until then, that's expected at this point in the plan); (b) `notify-send` a test notification (inside the nested session) → island auto-expands with the notification card within ~1s, no hover needed; (c) stock top panel is gone entirely, island is the only thing at the top of the nested screen; (d) moving the mouse to the screen's top-left corner (hot corner) still opens the Activities overview, and the Super key still works — confirms hiding `Main.panel` didn't take Activities access with it, matching the design doc's "no visible gap in functionality" goal for the panel's left side.

- [ ] **Step 7: Verify the stock panel's struts/workarea release cleanly (Review Focus item, flagged during design review)**

In the nested shell, maximize a window after enabling the extension. Expected: the window's top edge reaches the (now-hidden) panel's old position — i.e. it doesn't leave a dead gap where the invisible panel used to reserve space. If it does leave a gap, `Main.panel.hide()` alone isn't releasing the strut and the step's fix is to also clear it via `Main.layoutManager` before hiding (exact call to be determined only if this check actually fails — don't pre-emptively add code for a problem not observed).

- [ ] **Step 8: Commit**

```bash
git add lib/notch.js extension.js
git commit -m "feat: replace centerBox pill with the floating island, hide stock panel"
```

---

## Task 5: Quick Settings proxy — simple toggles

**Files:**
- Create: `lib/quickSettingsProxy.js`
- Test: `tests/quickSettingsProxy.test.js` (the one pure piece; the GObject-binding piece is UI code, verified live per Step 4 below, same split as Task 2)

**Interfaces:**
- Consumes: none from earlier tasks directly (operates on `Main.panel.statusArea.quickSettings.menu._grid.get_children()` per "Verified internals" above).
- Produces: `getQuickSettingsItems(): Clutter.Actor[]` (thin wrapper, exported so Task 6 and tests can stub/inspect it without reaching into `Main.panel` directly). `buildToggleProxy(realItem: St.Button): St.Button` — a new custom-styled `St.Button` with `toggle_mode: true`, bound one-way from `realItem.checked`/`realItem.title`/`realItem.gicon`/`realItem.icon-name`, and a `'clicked'` handler that calls `realItem.emit('clicked')`. `isSimpleToggle(item): boolean` (pure — `true` when `item.has_menu` is falsy and `item.slider` is undefined, i.e. not a `QuickMenuToggle`/`QuickSlider` — Task 6 handles those).

- [ ] **Step 1: Write the failing test for `isSimpleToggle`**

```javascript
// tests/quickSettingsProxy.test.js
import {isSimpleToggle} from '../lib/quickSettingsProxy.js';

assertEqual(isSimpleToggle({has_menu: false, slider: undefined}), true,
    'isSimpleToggle: plain toggle');
assertEqual(isSimpleToggle({has_menu: true, slider: undefined}), false,
    'isSimpleToggle: menu toggle excluded');
assertEqual(isSimpleToggle({has_menu: false, slider: {}}), false,
    'isSimpleToggle: slider excluded');
```

- [ ] **Step 2: Run test to verify it fails, then implement `isSimpleToggle` and run again to verify it passes**

Run: `gjs tests/quickSettingsProxy.test.js` (before and after).

- [ ] **Step 3: Implement `getQuickSettingsItems` and `buildToggleProxy`**

`getQuickSettingsItems()` returns `Main.panel.statusArea.quickSettings.menu._grid.get_children()`. `buildToggleProxy(realItem)` per the Interfaces block above — style class `dynamic-notch-qs-tile`, add `dynamic-notch-qs-tile-on` style pseudo-class or a second style class toggled via a `notify::checked` listener on the proxy itself (so the theme-accent background from Task 2 can target `:checked` the same way GNOME's own `.quick-toggle:checked` rule does).

- [ ] **Step 4: Verify live against the three simplest real toggles**

In the nested test shell, wire a temporary debug call (e.g. a keybinding-free scratch script run via Looking Glass, or a console.log dump) listing `getQuickSettingsItems().filter(isSimpleToggle).map(i => i.title)`. Expected output includes `"Dark Style"`, `"Night Light"` (when available), `"Screenshot"`/`"Settings"`/`"Lock"` — matching `DarkModeToggle`/`NightLightToggle`/`system.js`'s items found during investigation. Click a built proxy for Dark Style; expected: the real system dark/light theme actually switches (confirms `.emit('clicked')` reaches the real handler), and toggling dark mode via GNOME's own (still-hidden) Settings app flips the proxy's visual state back (confirms the `bind_property` mirror works both ways in practice even though wiring is one-directional by design).

- [ ] **Step 5: Commit**

```bash
git add lib/quickSettingsProxy.js tests/quickSettingsProxy.test.js
git commit -m "feat: proxy-and-bind simple Quick Settings toggles"
```

---

## Task 6: Quick Settings proxy — slider + menu-toggles, and assembly

**Files:**
- Modify: `lib/quickSettingsProxy.js`
- Modify: `stylesheet.css` (`.dynamic-notch-qs-hero`, `.dynamic-notch-qs-slider`)
- Modify: `lib/island.js` (new `setQuickSettingsContent`, mirroring Task 3's `setIdleContent`)
- Modify: `extension.js` (call it once from `enable()`)

**Interfaces:**
- Consumes: `getQuickSettingsItems` (Task 5). Replaces `isSimpleToggle` with the strictly more general `classifyItem` below — delete `isSimpleToggle` from `lib/quickSettingsProxy.js` and update its one call site (Step 4 of Task 5) to `classifyItem(item) === 'toggle'`.
- Produces: `buildQuickSettingsSection(): St.Widget` — iterates `getQuickSettingsItems()`, routes each through `classifyItem()` to the matching builder (`buildToggleProxy` / `buildSliderProxy` / `buildMenuToggleProxy`), and lays them out in a container per the approved free-layout mockup (icon-row for simple toggles, hero tile for the network/wired menu-toggle, slider row, remaining menu-toggles as smaller tiles). Out of scope: reacting live if the real grid's children change after this is built (e.g. a VPN connection appearing mid-session) — built once, at enable time; note this as a known limitation rather than silently failing to handle it, and leave adding live reconciliation to a future pass if it turns out to matter. `Island.setQuickSettingsContent(actor: Clutter.Actor): void` — same ownership pattern as `setIdleContent` (Task 3), but this content lives in the menu's box permanently (not cleared by `Notch.setState`, which only ever touches its own ephemeral-content slot — the two must be separate children of `this._menu.box`, never the same slot, or Task 4 Step 2's `setState('idle')` cleanup would destroy the Quick Settings section by mistake).
- Produces: `buildSliderProxy(realItem: QuickSlider): St.Widget` — a custom slider (reuse the existing `.dynamic-notch-media-progress-track`/`-fill` pattern from `lib/notch.js`'s `_buildMediaCard`, same manual-width-on-change approach, not a new widget kind) whose fill width mirrors `realItem.slider.value` via a `notify::value` listener, and whose own drag/click handler sets `realItem.slider.value` directly. `buildMenuToggleProxy(realItem: QuickMenuToggle): St.Widget` — a "hero" tile (per the approved mockup's free layout) showing `title`/`subtitle`, bound the same one-way way as `buildToggleProxy`, whose click opens the real `realItem.menu` (`.menu.open()`) positioned under the island, rather than rebuilding the network/VPN/power-profile picker UI — the design doc's explicit, lower-risk scope boundary (reskin the top-level tile, reuse the native flyout for anything nested).

- [ ] **Step 1: Write the failing test for routing**

```javascript
// appended to tests/quickSettingsProxy.test.js
import {classifyItem} from '../lib/quickSettingsProxy.js';

assertEqual(classifyItem({has_menu: false, slider: undefined}), 'toggle', 'classifyItem toggle');
assertEqual(classifyItem({has_menu: false, slider: {}}), 'slider', 'classifyItem slider');
assertEqual(classifyItem({has_menu: true, slider: undefined}), 'menu-toggle', 'classifyItem menu-toggle');
```

- [ ] **Step 2: Run to verify it fails, implement `classifyItem` (supersedes `isSimpleToggle`'s call sites), run again to verify it passes**

Run: `gjs tests/quickSettingsProxy.test.js`. Update Task 5's call sites (`buildToggleProxy` is only invoked for `'toggle'` now) accordingly.

- [ ] **Step 3: Implement `buildSliderProxy` and `buildMenuToggleProxy`**

As described in the Interfaces block.

- [ ] **Step 4: Implement `buildQuickSettingsSection` and `Island.setQuickSettingsContent`**

As described in the Interfaces block — keep the ephemeral-card slot (`Notch`'s `this._content`) and the Quick Settings section as two separate children of `this._menu.box`, added in whichever stacking order the approved mockup showed (ephemeral card above, Quick Settings below).

- [ ] **Step 5: Wire it once in `extension.js`**

In `enable()`, after `this._island = new Island(settings)`: `this._island.setQuickSettingsContent(buildQuickSettingsSection())`.

- [ ] **Step 6: Verify live**

In the nested shell: volume proxy tile's fill tracks the real volume (change it via the nested session's actual volume keys or `amixer`/`pactl` and watch the proxy update); clicking the Wi-Fi hero tile opens the real native network-picker flyout anchored near the island; the whole Quick Settings section is visible by hovering the island even with nothing playing and no notification pending (confirms Task 4 Step 2's fix actually pays off here); trigger a test notification while hovering — its card appears above the Quick Settings section, which stays put.

- [ ] **Step 7: Commit**

```bash
git add lib/quickSettingsProxy.js lib/island.js extension.js stylesheet.css tests/quickSettingsProxy.test.js
git commit -m "feat: proxy-and-bind the volume slider and menu-backed toggles, assemble the section"
```

---

## Task 7: Idle row — clock, status glyphs, keyboard layout, app-tray icons

**Files:**
- Create: `lib/panelIndicatorProxy.js`
- Modify: `lib/island.js` (assemble the idle row; call `Island.setIdleContent()` from Task 3)
- Modify: `extension.js` (construct the idle row once, alongside `Island`/`Notch`, in `enable()`)

**Interfaces:**
- Produces: `buildClockLabel(): St.Label` (binds `text` to `Main.panel.statusArea.dateMenu._clock.clock`, the same `GnomeDesktop.WallClock`-backed property GNOME's own date menu displays — confirm the exact private field name against the extracted `ui/dateMenu.js` before writing this step's code, same extract-and-verify approach used for Tasks 3/5/6, since this file wasn't pulled during this planning pass). `buildCoreStatusGlyphs(): St.Widget[]` — small icon-only proxies (via `buildToggleProxy`-style one-way `gicon`/`icon-name` binding, no click forwarding needed, these are read-only glyphs) for whichever of network/volume/power currently have a `QuickSettingsItem` in the grid. `buildKeyboardGlyph(): St.Widget | null` — `null` when `Main.panel.statusArea.keyboard` is undefined (Review Focus item); otherwise a small label/icon bound to it, click opens its real `.menu`. `getExtraTrayIndicators(): Clutter.Actor[]` — every `Main.panel.statusArea` entry whose key isn't in `CORE_ROLES = ['quickSettings', 'dateMenu', 'keyboard', 'activities', 'appMenu']` (exported `CORE_ROLES` constant, pure/testable membership check split out as `isCoreRole(role: string): boolean`).

- [ ] **Step 1: Write the failing test for `isCoreRole`**

```javascript
// tests/panelIndicatorProxy.test.js
import {isCoreRole} from '../lib/panelIndicatorProxy.js';

assertEqual(isCoreRole('quickSettings'), true, 'isCoreRole: quickSettings');
assertEqual(isCoreRole('some-appindicator-id'), false, 'isCoreRole: unknown role is extra');
```

- [ ] **Step 2: Run to verify it fails, implement `isCoreRole`/`CORE_ROLES`, run again to verify it passes**

Run: `gjs tests/panelIndicatorProxy.test.js`

- [ ] **Step 3: Implement the remaining functions**

Per the Interfaces block. `getExtraTrayIndicators()` iterates `Object.entries(Main.panel.statusArea)` and filters with `!isCoreRole(role)`.

- [ ] **Step 4: Assemble the idle row in `lib/island.js`**

`setIdleContent()` called once from `extension.js` with an `St.BoxLayout` containing: clock label, `buildCoreStatusGlyphs()`, `buildKeyboardGlyph()` (skipped if `null`), one small glyph per `getExtraTrayIndicators()` entry.

- [ ] **Step 5: Verify live in the nested shell**

Expected: clock updates live; if the nested session has more than one input source configured, a keyboard-layout glyph appears and clicking it opens the real input-source menu; if only one, no glyph and no error in `journalctl`. Confirm no `JS ERROR`/`JS WARNING` mentioning `dynamic-notch` via `journalctl --user -b | grep -i dynamic-notch` inside the nested session (or its own log, per however the nested shell's stdout/journal is being captured — don't assume the outer session's journal captures the nested one).

- [ ] **Step 6: Commit**

```bash
git add lib/panelIndicatorProxy.js lib/island.js extension.js tests/panelIndicatorProxy.test.js
git commit -m "feat: idle row with clock, status glyphs, keyboard layout, and tray icons"
```

---

## Task 8: Bounce animation + final sizing pass

**Files:**
- Modify: `lib/island.js` (open/close animation)
- Modify: `stylesheet.css` (final margin/radius values)

**Interfaces:**
- Consumes: `Island` from Task 3 (adds animation to its existing `open()`/`close()`, doesn't change their external signatures).

- [ ] **Step 1: Implement the bounce via `actor.ease()`**

On `open()`: `this._actor.ease({scale_x: 1, scale_y: 1, duration: 320, mode: Clutter.AnimationMode.EASE_OUT_BACK})` starting from a smaller pre-set scale (set `scale_x`/`scale_y` to e.g. `0.85` and `opacity` to 0 just before the open, as the animation's start state). Mirror in reverse for `close()` with a shorter duration and a non-overshoot mode (`EASE_IN_QUAD` or similar — a bounce on the way in reads as playful; a bounce on the way out reads as laggy, same reasoning the design doc left to the builder).

- [ ] **Step 2: Verify live — visually confirm the overshoot reads as a "bounce", not a glitch**

In the nested shell: trigger a notification, watch the island's open animation. Expected: a brief overshoot-then-settle, not a hard pop and not an overly long wobble. Adjust `duration`/mode if it reads wrong — this is a judgment call the human partner should sign off on, not a pass/fail test.

- [ ] **Step 3: Commit**

```bash
git add lib/island.js stylesheet.css
git commit -m "feat: bounce-style open animation for the island"
```

---

## Task 9: Layout customization (preferences)

**Files:**
- Create: `lib/moduleLayout.js`
- Test: `tests/moduleLayout.test.js`
- Modify: `schemas/org.gnome.shell.extensions.dynamic-notch.gschema.xml` (new `module-order` key)
- Modify: `prefs.js` (reorderable list)
- Modify: `lib/island.js` (read `module-order` to decide idle-row/expanded-view ordering and visibility)

**Interfaces:**
- Produces: `DEFAULT_MODULE_ORDER: string[]` (e.g. `['clock', 'network', 'volume', 'power', 'keyboard', 'tray']` for the idle row — exact ids only need to be internally consistent between this file and `lib/island.js`, no external contract to match). `mergeModuleOrder(saved: string[], known: string[] = DEFAULT_MODULE_ORDER): string[]` — pure function: saved modules keep their saved relative order, any `known` module missing from `saved` (e.g. a module added in a later release) is appended at the end once, any `saved` entry no longer in `known` is dropped.

- [ ] **Step 1: Write the failing tests for `mergeModuleOrder`**

```javascript
// tests/moduleLayout.test.js
import {mergeModuleOrder} from '../lib/moduleLayout.js';

assertEqual(mergeModuleOrder(['volume', 'clock'], ['clock', 'volume']),
    ['volume', 'clock'], 'mergeModuleOrder keeps saved order');
assertEqual(mergeModuleOrder(['clock'], ['clock', 'keyboard']),
    ['clock', 'keyboard'], 'mergeModuleOrder appends a newly-known module');
assertEqual(mergeModuleOrder(['clock', 'removed-module'], ['clock']),
    ['clock'], 'mergeModuleOrder drops a module no longer known');
```

- [ ] **Step 2: Run to verify it fails, implement, run again to verify it passes**

Run: `gjs tests/moduleLayout.test.js`

- [ ] **Step 3: Add the `module-order` gschema key**

```xml
<key type="as" name="module-order">
  <default>['clock', 'network', 'volume', 'power', 'keyboard', 'tray']</default>
  <summary>Idle-row module order</summary>
  <description>Which status modules show in the island and in what order.</description>
</key>
```

Run `glib-compile-schemas schemas/` after editing.

- [ ] **Step 4: Add the reorderable list to `prefs.js`**

One `Adw.ActionRow` per module (title = a human label, e.g. "Clock", "Network"), each with an up and a down `Gtk.Button` (simplest correct reordering UI — full GTK4 drag-and-drop is explicitly out of scope per the design doc's deferral of in-island dragging; the prefs list only needs a working reorder, not drag gestures) that swap the module's position in the backing array and write it back via `settings.set_strv('module-order', newOrder)`. Each row also gets a `Gtk.Switch` for visibility, backed by the same `module-order` array: a module's absence from the array means hidden — simplest representation, no second key needed.

- [ ] **Step 5: Wire `lib/island.js` to read `module-order`**

`setIdleContent()`'s assembly (Task 7) iterates `mergeModuleOrder(settings.get_strv('module-order'), DEFAULT_MODULE_ORDER)` instead of a hardcoded order, skipping any module id with no builder function available (defensive, same spirit as the keyboard-glyph `null` case).

- [ ] **Step 6: Verify live**

In the nested shell: open preferences (`gnome-extensions prefs dynamic-notch@local` inside the nested session), reorder/hide a module, confirm the island's idle row updates accordingly without needing a Shell restart (re-read settings on `changed::module-order`, same live-update pattern as the existing `media-enabled`/`notifications-enabled` wiring in `extension.js`).

- [ ] **Step 7: Commit**

```bash
git add lib/moduleLayout.js lib/island.js prefs.js schemas/org.gnome.shell.extensions.dynamic-notch.gschema.xml tests/moduleLayout.test.js
git commit -m "feat: user-configurable idle-row module order and visibility"
```

---

## Task 10: Full regression pass + handoff

**Files:**
- Modify: `README.md` (document the new behavior/architecture briefly)

- [ ] **Step 1: Run every existing test file**

Run: `for f in tests/*.test.js; do gjs "$f" || echo "FAILED: $f"; done`
Expected: all PASS, none FAILED.

- [ ] **Step 2: Full walkthrough in the nested test shell, covering every Review Focus item**

Re-verify, in one session: (a) disabling the extension while a proxied flyout is open restores the stock panel cleanly; (b) single-input-source machine (or temporarily reduce to one input source) doesn't crash the idle row; (c) temporarily force an unknown accent-color value via `gsettings set org.gnome.desktop.interface accent-color <bogus>` (inside the nested session only) and confirm no crash/fallback color applies; (d) a fullscreen window on the island's own monitor hides it, and one on a secondary monitor (if available) doesn't; (e) rapid double-click on a proxied toggle doesn't desync its visual state from the real one.

- [ ] **Step 3: Update `README.md`**

Short section describing the island replaces the stock panel, where its settings live, and the "What's deferred" list from the design doc's Non-goals (AI avatar, in-island drag-and-drop) so a future reader isn't surprised they're missing.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: document the panel-replacement island"
```

- [ ] **Step 5: Ask the human partner before any real-shell restart**

Per the project's standing constraint: only restart the human partner's live GNOME Shell, with their explicit go-ahead, as the very last step of this whole project — not before. Nothing in this task performs that restart automatically.
