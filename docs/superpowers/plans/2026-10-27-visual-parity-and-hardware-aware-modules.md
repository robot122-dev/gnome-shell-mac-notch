# Visual Parity, Hardware-Aware Modules, and Notification Dedup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the island's visuals match the human partner's own Figma reference exactly, make Quick Settings tiles disappear on hardware that doesn't have them (no manual profile switch — the same real-indicator visibility proxying the idle row already uses), and stop notifications from showing twice (native banner + our mirror).

**Architecture:** Same proxy-and-bind approach as the rest of this codebase — no new subsystems. Quick Settings tile proxies gain the same one-way `visible` mirror the idle-row glyphs already have (`lib/panelIndicatorProxy.js`'s `bind_property('visible', ...)` pattern); theme-driven surfaces get their flat hardcoded colors replaced with the exact values read from the human partner's mockup; notification suppression gets verified against GNOME's real signal-ordering and its default flipped.

**Tech Stack:** GJS/ES modules, St/Clutter, GObject bindings — unchanged from the rest of the project.

**Spec:** `docs/superpowers/specs/2026-10-26-dynamic-notch-panel-replacement-design.md` (this plan is an addendum — it doesn't change that spec's anti-goals, it corrects deviations from them and from the human partner's own now-authoritative visual reference, the mockup at `https://cold-sphere-54825312.figma.site/`).

## Prerequisite — do not start until this lands

The final-review fix wave for the original 10-task plan is in flight right now in another part of this session (ledger: `.superpowers/sdd/2026-10-26-dynamic-notch-panel-replacement/progress.md`, findings C1/C2/I1-I4/M). It touches the exact same files this plan touches (`extension.js`, `lib/island.js`, `lib/notch.js`, `lib/quickSettingsProxy.js`, `lib/theme.js`, `stylesheet.css`). **Wait for that wave to commit and pass its scoped re-review before starting Task 1 below.** Starting concurrently will produce merge conflicts and duplicate work — in particular, that fix wave already applies the exact accent-tint values (`rgba(accent, 0.16)` fill / `0.22` border) this plan was going to ask for; don't redo it.

## Global Constraints

- Work on `master` directly — no worktree, no branch, no PR ceremony (project standing rule).
- Test ONLY in a nested shell (`dbus-run-session -- gnome-shell --nested --wayland`) — never restart or touch the real/live GNOME Shell session, at any point in this plan.
- Never reparent any real GNOME/third-party widget out of its original actor-tree parent.
- Never reimplement NetworkManager/UPower/power-profiles-daemon/color-manager/input-source/session-management (lock/power) logic — proxy-and-bind only: forward activation via `.emit()`/`clicked`, mirror state one-way via `bind_property`/`notify::`.
- `enable()`/`disable()` must stay fully reversible with zero leaked connections on real GNOME objects.
- A real-Shell restart happens only once, at the very end of the whole project, only with the human partner's explicit go-ahead — never automatically, never proposed proactively before that point. Nothing in this plan performs or suggests it.

## Review Focus

- A real Quick Settings item that is invisible at `enable()` time (no Bluetooth adapter) but becomes available later in the same session (adapter hot-plugged) won't get a proxy at all, since the section is still built once from a snapshot — same already-documented limitation as the rest of the Quick Settings proxy; don't silently promise live reconciliation.
- `suppress-banners`' default flip only affects fresh installs — anyone who already has the key explicitly saved in dconf (even to its old default `false`) keeps their own value; verify this is actually true for this GSettings schema rather than assuming it.
- In `buildQuickSettingsSection()`, skipping an invisible menu-toggle must not leave `hero` stuck `null` when a later, visible menu-toggle exists — the hero-selection loop must pick the first *visible* one, not just the first one.
- Every new themed surface (popup panel, media card, slider/neutral-tile backgrounds) must derive its color from the same `applyTheme()`/`ThemeWatcher` callback path the pill already uses (Finding I4) — not a second hardcoded flat color that silently stops tracking light/dark or accent changes.
- If Task 4's footer proxy ships, it must share `quickSettingsProxy.js`'s existing `_setRealMenuAncestorVisible`-style open/close bookkeeping rather than inventing a second, inconsistent mechanism for showing the real action's own popup/confirmation (if any).

---

### Task 1: Quick Settings tiles mirror real hardware visibility

**Files:**
- Modify: `lib/quickSettingsProxy.js` (`buildToggleProxy`, `buildSliderProxy`, `buildMenuToggleProxy`, `buildQuickSettingsSection`)

**Interfaces:**
- Consumes: `getQuickSettingsItems()` (existing), the existing `bind_property('visible', ...)` pattern already used in `lib/panelIndicatorProxy.js`'s `buildCoreStatusGlyphs`/`buildTrayIndicatorProxy`.
- Produces: no new exports; same three builder functions and `buildQuickSettingsSection()`, now hardware-visibility-correct.

- [ ] **Step 1: Confirm real behavior for an item with no hardware, live**

In the nested test shell (`--unsafe-mode`), use `org.gnome.Shell.Eval` or Looking Glass to inspect a real QuickToggle/QuickMenuToggle for hardware this test machine lacks (or temporarily fake absence via `rfkill`/disabling Bluetooth in the nested session only — never the host). Confirm whether it stays a child of `quickSettings.menu._grid` with `visible === false`, or is removed from the grid entirely. Record which, in your report — the fix below works either way, but this settles whether the `visible`-skip in Step 3 ever actually fires on real hardware vs. is purely defensive.

- [ ] **Step 2: Add one-way `visible` mirroring to each builder**

In `buildToggleProxy`, `buildSliderProxy`, and `buildMenuToggleProxy`, add
`realItem.bind_property('visible', proxy, 'visible', GObject.BindingFlags.SYNC_CREATE);`
right alongside each function's existing `checked`/`title` bindings — same one-way, no-reverse-flow style already used there and in `panelIndicatorProxy.js`.

- [ ] **Step 3: Skip invisible items when assembling the section**

In `buildQuickSettingsSection()`'s loop over `getQuickSettingsItems()`, skip an item outright (`if ('visible' in item && !item.visible) continue;`, placed before the existing `classifyItem`/hero-selection logic) so an invisible real item never becomes a hero candidate or takes a layout slot. Guard with `'visible' in item` the same defensive way the file already guards `gicon`/`iconName`/`subtitle` — don't assume every grid child has the property.

- [ ] **Step 4: Live-verify in the nested shell**

Screenshot the Quick Settings popup with the faked-absent hardware from Step 1; confirm the corresponding tile is simply not there (not a blank gap, not a non-functional ghost tile). Re-enable the hardware, restart the nested shell (full `enable()`/`disable()` cycle is a snapshot-once construction, so a live toggle won't update it — that's expected, see Review Focus), confirm the tile is back.

- [ ] **Step 5: Run the existing unit suite and commit**

```bash
for f in tests/*.test.js; do gjs -m "$f" || echo "FAILED: $f"; done
git add lib/quickSettingsProxy.js
git commit -m "fix: Quick Settings tile proxies mirror real hardware visibility"
```

---

### Task 2: Stop duplicate notifications (native banner + our mirror)

**Files:**
- Modify: `lib/notificationMirror.js`
- Modify: `schemas/org.gnome.shell.extensions.dynamic-notch.gschema.xml` (default for `suppress-banners`)
- Modify: `README.md` (the line describing `suppress-banners`' default)

**Interfaces:**
- Consumes: `Main.messageTray`'s real `'source-added'`/`'notification-added'` signals (existing).
- Produces: no interface changes — same `NotificationMirror` public shape (`connect`/`disconnect`/`setSuppressBanners`/`destroy`).

- [ ] **Step 1: Confirm the actual root cause live, don't assume**

In the nested shell, trigger a `notify-send` test notification with `suppress-banners` on. Watch whether the native banner still appears. If it does, the bug is signal-ordering: `NotificationMirror._addSource()`'s `source.connect('notification-added', ...)` is registered strictly after `enable()` runs, which is after `Main.messageTray`'s own internal listener that decides whether to show a banner — so our `notification.acknowledged = true` lands too late to matter for that notification. Confirm this by reading the real `messageTray.js` (gresource-extract it from whichever bundle actually ships it on this machine — Task 1's own investigation step already established how to locate real Shell `ui/*.js` sources; reuse that path) and checking exactly what triggers banner suppression (`acknowledged`, a different flag, or a method call) and when it's read relative to signal emission order.

- [ ] **Step 2: Fix suppression to actually land in time**

Based on Step 1's finding, make `_onNotificationAdded` suppress the banner reliably — likely setting `notification.acknowledged = true` is the right flag but needs to run before MessageTray's own handler reads it (e.g. connect with `GObject.ConnectFlags.CONNECT_AFTER` unset / explicit ordering, or hook a point that fires earlier than `'notification-added'` if the real code reads `acknowledged` at emission time rather than notification-construction time). Keep the fix to this one mechanism — don't build a second notification-tracking system.

- [ ] **Step 3: Flip the schema default and update docs**

In the gschema XML, change `suppress-banners`' `<default>` from `false` to `true` — the island is meant to be the primary notification surface now that it fully replaces the stock panel, so seeing both is the surprising case, not the norm. Run `glib-compile-schemas schemas/` after editing. Update the one README line (`Known limitations`/preferences section) that currently says "off by default."

- [ ] **Step 4: Verify both the fresh-install and existing-user cases**

Fresh nested-session test (no prior dconf value): confirm `suppress-banners` reads `true` and only the island shows a test notification, no native banner. Then, with `GSETTINGS_BACKEND=memory` still set, explicitly `gsettings set ... suppress-banners false` to simulate an existing user's saved preference, restart the nested shell, confirm their explicit `false` is respected (not silently overridden by the new schema default) — this is Review Focus's second item.

- [ ] **Step 5: Commit**

```bash
glib-compile-schemas schemas/
git add lib/notificationMirror.js schemas/ README.md
git commit -m "fix: suppress native banners actually land in time; default to suppressed"
```

---

### Task 3: Match the mockup's popup/media/neutral-surface chrome exactly

**Files:**
- Modify: `stylesheet.css`
- Modify: `lib/island.js` (`applyTheme()`, if the popup panel's color needs to move from a static class to a theme-driven inline style, same shape as the pill's own fix in the prerequisite fix wave)

**Interfaces:**
- Consumes: whatever `applyTheme(hex, isDark)` callback shape the prerequisite fix wave leaves in `lib/island.js` and `lib/quickSettingsProxy.js`'s `setQsAccentRgb()` — read the post-fix-wave code first, don't assume the pre-fix-wave shape from this plan's own research.
- Produces: no new exports.

- [ ] **Step 1: Apply the mockup's exact computed values**

These were read directly from the mockup's live DOM via devtools (not estimated), so use them as-is rather than re-deriving:
- Expanded popup panel: `background-color: rgba(7, 8, 10, 0.92)`, `border-radius: 24px`, `border: 1px solid rgba(255, 255, 255, 0.07)`.
- Media/"now playing" card: `background-color: rgba(255, 255, 255, 0.067)`, `border-radius: 16px`, `border: 1px solid rgba(255, 255, 255, 0.055)`.
- Volume-row / neutral ("off") tile backgrounds: `background-color: rgba(255, 255, 255, 0.043)`, `border-radius: 14-15px`, border `rgba(255, 255, 255, 0.035)`.
- Light-mode equivalents for the panel/media/neutral surfaces weren't shown in the mockup's expanded state (only idle was shown light) — scale them from the already-approved light pill values (`rgba(250,249,246,0.89)` base, `rgba(41,40,37)` text) using the same alpha deltas as the dark versions above; this is the implementer's judgment call, not pinned by the mockup.
- Explicitly skip `backdrop-filter`/blur — St's CSS engine doesn't support it; a real blur would need a `Shell.BlurEffect` applied programmatically, which is new scope beyond matching color/shape. Leave a `shortcut:` comment noting this and that upgrading to a real blur effect is a future task, not this one.

- [ ] **Step 2: Wire the popup panel's color to `applyTheme()`**

If the panel's background is still a flat stylesheet color (not yet theme-driven), move it to the same inline-style-on-callback pattern the pill itself now uses, so it tracks light/dark and accent changes live — don't leave two different theming mechanisms side by side.

- [ ] **Step 3: Live-verify in the nested shell, both color schemes**

Screenshot the expanded popup in dark and light `color-scheme` (`gsettings set org.gnome.desktop.interface color-scheme ...`, nested session only). Confirm panel/media-card/neutral-tile colors visibly match the mockup's values, not just that the CSS parses.

- [ ] **Step 4: Run the unit suite and commit**

```bash
for f in tests/*.test.js; do gjs -m "$f" || echo "FAILED: $f"; done
git add stylesheet.css lib/island.js
git commit -m "style: match popup/media/neutral-surface chrome to the approved mockup"
```

---

### Task 4: Footer actions (lock / power / settings) — investigate before building

**Files:**
- Modify: `lib/panelIndicatorProxy.js` or `lib/quickSettingsProxy.js` (whichever already owns proxying Quick-Settings-adjacent real UI — decide based on Step 1's finding)
- Modify: `lib/island.js` / `extension.js` only if a new section needs wiring into the popup

**Interfaces:**
- Consumes: whatever real object Step 1 finds (likely `Main.panel.statusArea.quickSettings.menu`'s own header/footer actor, distinct from `_grid`).
- Produces: at most one new builder function, same `St.Button` proxy shape as the rest of this file.

- [ ] **Step 1: Investigate whether a real, proxyable footer exists**

Using Looking Glass / gresource-extracted `quickSettings.js` in the nested shell, determine whether GNOME 46's real `QuickSettingsMenu` exposes Lock Screen / Power / Settings-app actions as real, independently clickable objects (outside `_grid`, likely on the menu's own header). If the mockup's "lock/power/settings/vpn" row maps 1:1 to real GNOME affordances: proxy-and-bind each the same way `buildTrayIndicatorProxy` proxies an arbitrary indicator — forward `clicked`, mirror `visible`/icon, never reparent.

- [ ] **Step 2: Stop here and report if it doesn't map cleanly**

If any of lock/power/settings/vpn has no real, independently-clickable GNOME object to proxy (for example if "lock" is only reachable by first opening the real Quick Settings popup's own system menu, not as a standalone action), do not build new lock/power/session logic from scratch — that reimplements session-management logic this project's anti-goals explicitly forbid. Stop, report exactly which action(s) don't map, and let the human partner decide whether to drop that part of the mockup or accept a different real affordance (e.g. proxying `Main.panel.statusArea.quickSettings` itself opening the real system menu for a "more" action) — do not guess this decision.

- [ ] **Step 3 (only for actions that do map cleanly): Build and wire the proxy, verify live, commit**

Same proxy-and-bind shape as the rest of the file; live-verify each action actually performs the real GNOME behavior (lock really locks the nested session's screen, etc.) via screenshot/real interaction, not a D-Bus `Eval` state read. Commit separately from Task 1-3's work so a partial Task 4 (some actions mapped, others dropped per Step 2) is still a clean, reviewable change.

```bash
git add <files touched>
git commit -m "feat: proxy real lock/power/settings footer actions where GNOME exposes them"
```

---

### Task 5: Menu-tile flyouts must actually render in front of the island popup

Added mid-execution (ledger ruling, Task 4): Task 4's implementer found that the real flyout of a menu-backed tile (`realItem.menu`, a QuickToggleMenu — network hero, VPN, Bluetooth, power profile, and the real Power/ShutdownItem) lands at stage ~(392,0) BEHIND the island popup: `buildMenuToggleProxy`'s `menu.actor.set_position(...)` reposition is overridden by the real overlay's BinLayout, and nothing raises it above the island. This is a pre-existing defect in the 2026-10-26 C1 fix (`_setRealMenuAncestorVisible` makes the ancestor visible but not placed/stacked correctly) and the human partner reports "functions work crookedly".

**Files:**
- Modify: `lib/quickSettingsProxy.js` (`buildMenuToggleProxy`, `_setRealMenuAncestorVisible`, `resetMenuToggleAncestor`, and — only once the flyout works — add the Power footer proxy via the same path)
- Modify: `lib/island.js` only if stacking/anchoring needs an Island-side hook

**Interfaces:**
- Consumes: the existing flyout open path (`realItem.menu.open()`, `qsMenu.actor.show()`/`_boxPointer.hide()` ref-counting) and Task 4's footer proxy builder.
- Produces: no new exports required; menu-tile flyouts visible, correctly placed (under/next to the clicked tile, inside screen), above the island popup, and interactive; Power proxy in the footer opening the real power flyout.

- [ ] **Step 1: Reproduce and diagnose live in the nested shell.** Screenshot the current hero-tile click (flyout missing/behind). Using `org.gnome.Shell.Eval`, dump the flyout actor's parent chain, allocation, and stacking vs the island popup (`Main.layoutManager` chrome order, `Main.uiGroup` children). State the actual cause, not a guess.
- [ ] **Step 2: Fix placement and stacking without reparenting any real widget** (anti-goal). Options to evaluate against the real code: raise the shared real ancestor/overlay above the island chrome (`Main.uiGroup.set_child_above_sibling` on the real `qsMenu.actor`'s own existing parent chain — that is reordering, not reparenting), and position via the overlay's actual layout properties (e.g. BinLayout alignment/margins, or `x`/`y` constraints the layout honours) instead of `set_position`. Pick the smallest option that works; restore exact original state in `resetMenuToggleAncestor()`/`disable()`.
- [ ] **Step 3: Verify by real screenshots** (nested shell, dark and light): hero network tile, Bluetooth/VPN tiles, power-profile tile each open a visible, interactive flyout in front of the popup, inside the screen; selecting an item in the flyout works (e.g. choose a network/profile in the real menu); clicking outside / re-clicking closes it; island popup state stays sane; 3x disable/enable leaves the real QS menu pristine (hidden, `_boxPointer` shown, ref-count 0).
- [ ] **Step 4: Power footer proxy.** Using the working flyout path, add a round Power button to the footer row (proxy of the real `ShutdownItem` inside `SystemItem`, same bind/visibility pattern as Settings/Lock) that opens the real power flyout. Do NOT trigger a real shutdown/suspend/logout on the host under any circumstance — verify the flyout opens and lists the real actions, nothing more.
- [ ] **Step 5: Run the unit suite and commit** (`fix: menu-tile flyouts render above the island popup; add Power footer proxy`).
