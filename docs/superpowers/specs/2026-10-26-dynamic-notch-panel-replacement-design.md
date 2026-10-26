# Dynamic Notch — Panel Replacement — Design

## Intent & why

The original Dynamic Notch build added a small pill *next to* the stock
GNOME top bar (additive only, by explicit design). The human partner has
since decided that was the wrong target: they want the pill to become
the top bar — a single floating, iPhone-style "island" that replaces the
stock GNOME panel entirely, looks and animates better than it, adapts to
the system's own theme/accent color, and folds in everything the stock
panel's Quick Settings menu offers (network, volume, VPN, power profile,
night light, dark style, screen recording, lock, power, keyboard layout,
app-tray icons) alongside the already-working media/notification cards —
in a layout the human partner can rearrange themselves.

This is a deliberate escalation in scope from a bug fix to a new feature
set, decided in conversation with the human partner on 2026-10-26, right
after a live-session bug fix (see "Current state" below) exposed how the
existing pill's show/hide logic worked.

## Current state (what exists today)

- `extension.js` / `lib/notch.js` / `lib/mediaSource.js` /
  `lib/notificationMirror.js` / `lib/formatting.js` / `stylesheet.css` —
  the existing additive pill, documented in
  `docs/superpowers/specs/2026-10-26-dynamic-notch-design.md`. It lives
  inside `Main.panel._centerBox`, next to the clock, and uses a
  hand-rolled `PopupMenu.PopupMenu` for its expanded card.
- A real bug was found and fixed in this same session (uncommitted, in
  `lib/notch.js`): `setState()` never called `this._menu.open()`, so
  media/notification content was built but only ever became visible if
  the user happened to hover/click the pill at the right moment — which
  is also what made the "black blob with nothing in it" the human
  partner originally saw. The fix makes `setState()` open the menu
  itself when there's real content, and removes the hover-triggers-toggle
  wiring (which would otherwise instantly re-close an auto-shown card on
  hover). This fix is a prerequisite for this project, not a goal of it —
  it should land as its own small commit before the panel-replacement
  work begins.
- Target machine note, corrected from the original design doc: the
  original doc states "X11 session"; this session found
  `XDG_SESSION_TYPE=wayland` (`loginctl show-session ... Type=wayland`)
  with Xwayland providing `DISPLAY=:0` for X11 tooling. Doesn't change
  the extension API (GNOME Shell extensions are compositor-agnostic at
  this level), but screenshot/introspection tooling used for
  verification should assume Wayland, not X11, going forward.
- **Known hazard, found this session:** running a nested test shell
  (`dbus-run-session -- gnome-shell --nested --wayland`) left the real
  session's `import -window root` (ImageMagick) and `xdotool`
  window-introspection calls failing ("Resource temporarily
  unavailable", `_NET_ACTIVE_WINDOW` errors) even after the nested shell
  was killed, on this machine. Screenshot-based verification during this
  project should budget for that: confirm screenshot tooling works
  *before* relying on it, and have the human partner eyeball the result
  directly as a fallback.
- Two third-party extensions beyond `dynamic-notch@local` are currently
  enabled and relevant to scope: `g3kb-switch@g3kb-switch.org` (keyboard
  layout indicator/switcher) and `ubuntu-appindicators@ubuntu.com`
  (legacy app-tray icon support, `StatusNotifierItem`). Both currently
  place icons directly in the stock panel.

## Goals

- A single floating pill ("the island"), centered at the top of the
  screen, with a visible gap between it and the screen's top edge,
  rounded on all four corners (confirmed via mockup, 2026-10-26 — "Option
  B", not flush/merged with the screen edge).
- The island is a top-level actor in `Main.layoutManager.uiGroup`, not a
  child of the stock panel — it must keep working with the same visual
  position and behavior once the stock panel is hidden.
- The stock GNOME top panel (`Main.panel`) is hidden entirely while the
  extension is enabled, and restored exactly on `disable()` — no visible
  gap in functionality (Activities hot-corner / <kbd>Super</kbd> still
  work; they don't depend on the panel being visible) and no leftover
  state if the extension crashes or is force-disabled.
- **Idle state**: never blank/purely decorative. Always shows the clock
  (correctly localized/live-updating), compact status glyphs for
  network, volume, and power, the keyboard-layout indicator, and any
  app-tray icons — i.e. feature parity with everything currently visible
  at a glance on the stock panel (confirmed 2026-10-26, mockup "A —
  включены").
- **Expanded ("bounce") state**: opens on hover or click (reusing the
  already-fixed auto-open state machine in `lib/notch.js`), and now
  always available — not gated to "something is happening" the way
  media/notification cards are today — because glancing at/adjusting
  Quick Settings shouldn't require media to be playing first. It shows,
  together, in one surface: whatever ephemeral card is active (media
  now-playing / notification — unchanged, already built) plus the full
  Quick Settings surface: screen recording, settings shortcut, lock,
  power, volume slider, network/Wi-Fi (with its existing network-picker
  flyout), VPN, power profile, night light, dark style.
- Quick Settings content is **functionally the real, unmodified GNOME
  logic** (NetworkManager/UPower/power-profiles-daemon/color-manager
  wiring already vetted and working on this machine) but in a **freely
  custom visual layout** (confirmed 2026-10-26, mockup "B — свободная
  раскладка") — not a reskin of the stock grid, a genuinely different
  arrangement — achieved without physically relocating GNOME's real
  widgets (see "Approaches" and "Design decisions" below for how).
- **Theming**: the island's custom skin adapts to the system's accent
  color and light/dark style (GNOME's `org.gnome.desktop.interface`
  `accent-color` / `color-scheme`), live — not a fixed hardcoded palette.
- **Layout customization**: which modules appear and in what order is
  user-configurable from the extension's existing Adwaita preferences
  window (`prefs.js`), with drag-reorder and show/hide per module.
  Rearranging the layout live, by dragging tiles directly inside the
  island, is wanted but explicitly deferred (see Non-goals).
- **Fullscreen behavior**: the island auto-hides when a window goes
  fullscreen on its monitor, mirroring the stock panel's existing
  behavior (confirmed 2026-10-26, mockup "B").
- Clean, reversible `enable()`/`disable()`: no actor left reparented out
  of its original tree, no dangling signal handlers, stock panel
  restored to exactly its prior state.

## Non-goals (this build)

- **AI avatar idea** (explicitly raised by the human partner for later):
  a pixel-art avatar in the idle/collapsed state and a fuller avatar in
  the expanded state, animated to reflect status/current task. Noted
  here so it isn't lost — **not** part of this build. A future design
  doc should cover it on its own once the standard-functionality
  replacement above is working and approved.
- **Live drag-and-drop rearranging directly inside the island.**
  Confirmed wanted (2026-10-26) but explicitly deferred to a follow-up
  iteration, same bucket as the AI avatar idea, once the rest of this
  build is working. This build's layout customization lives in the
  preferences window only (see Goals).
- The stock panel's **left side** (Activities button / app/workspace
  indicator area). The human partner never raised a complaint about it;
  left untouched for this build (my call — flagged to the human partner
  during doc review).
- The stock date menu's **calendar grid** (month view). Notifications
  already flow through the extension's own mirror pipeline
  (`lib/notificationMirror.js`), so there's no behavioral gap; the
  calendar view itself is deferred as a nice-to-have, not required for
  feature parity (my call — flagged to the human partner during doc
  review).
- Still GNOME Shell only (no KDE/wlroots), still local install only (no
  extensions.gnome.org packaging) — unchanged from the original design
  doc.
- Still no volume/brightness/battery HUD beyond what Quick Settings
  itself already shows — unchanged non-goal from the original doc.

## Anti-goals

- Must **not** reimplement NetworkManager, UPower, power-profiles-daemon,
  or color/night-light/dark-style logic. All of that must keep running
  through GNOME's existing Quick Settings menu and indicators, untouched
  — explicitly requested by the human partner after seeing the toggle
  list, specifically to avoid the risk of breaking their real Wi-Fi/VPN.
- Must **not** reparent GNOME's native Quick Settings (or app-indicator,
  or keyboard-layout) widgets out of their original place in the actor
  tree, even though the layout around them is fully custom now — see
  "proxy-and-bind" under Design decisions for how free layout is
  achieved without this. The risk of leaving a real system widget
  stranded if the extension dies uncleanly is unacceptable given the
  "fully reversible" goal.
- Must **not** restart the human partner's live GNOME Shell during
  iterative development. Test exclusively in a nested test shell
  (`dbus-run-session -- gnome-shell --nested --wayland`), consistent with
  the constraint already in the original design doc — doubly important
  now given this session's live-shell restart briefly dropped the X
  server and the nested-shell experiment broke screenshot tooling
  afterward. A real-shell restart, if ever needed, happens once at the
  very end, with the human partner's explicit go-ahead, the same rule as
  the original doc.
- Must not leave the stock top panel hidden or half-restored if the
  extension is disabled, crashes, or is force-reloaded.

## Approaches considered

*(How to get a freely custom layout for Quick Settings — and now also
the keyboard-layout and app-tray icons — while reusing their real logic
untouched. This is the central technical question of this project; once
the Goals above are fixed, shape/placement and panel-hiding are not
meaningfully a choice.)*

1. **Reparent the real widgets into the island's own actor tree.** Most
   direct, but if the extension crashes or is force-disabled mid-session,
   GNOME's own system widgets can be left detached from their normal
   home — directly violates the "fully reversible" anti-goal above.
   Rejected.
2. **Reskin the stock Quick Settings menu as one block, redirected to
   anchor on the island.** Safe (nothing moves), but only gives a
   recolored version of GNOME's own grid — ruled out once "свободная
   раскладка" (freely custom layout) was confirmed as the actual want;
   a single reskinned block can't be freely rearranged. Superseded by #4.
3. **Rebuild every toggle from scratch** against NM/UPower/GSettings/
   power-profiles-daemon directly. Maximum visual freedom, but large new
   surface area and exactly the reimplementation risk the human partner
   asked to avoid. Rejected.
4. **Proxy-and-bind.** Leave every real widget (Quick Settings toggles,
   the keyboard-layout indicator, app-tray icons) exactly where GNOME/its
   extension created it, invisible but alive. Build our own custom-styled
   actors in whatever layout we want; each one (a) forwards activation to
   the real widget's own handler when clicked/toggled, instead of
   reimplementing what the click does, and (b) binds its visual state
   (on/off, icon, label) to the real widget's state via property/signal
   connections, so it stays in sync automatically. Nothing is reparented,
   nothing is reimplemented, and the layout is ours to design freely.
   **Chosen** — it's the only option that satisfies both the free-layout
   want and the "don't touch the real logic, don't reparent it" anti-goal
   at the same time.

## Design decisions (locked)

- **Island container**: new top-level `St.Widget`/button added to
  `Main.layoutManager.uiGroup` (not `Main.panel._centerBox` as today),
  manually positioned top-center with a fixed margin from the screen's
  top edge (mockup "Option B"), fully rounded corners in both idle and
  expanded states.
- **Stock panel**: hidden via `Main.panel.actor.hide()` (or equivalent)
  in `enable()`, shown again in `disable()`. No other change to
  `Main.panel` internals.
- **Expanded-view trigger**: extends the state machine already fixed in
  `lib/notch.js` this session. Quick Settings content is available on
  hover/click regardless of `idle`/`media`/`notification` state; the
  ephemeral media/notification card (if any) displays alongside it in
  the same expanded surface, not gated behind it. Because Quick Settings
  is now proxy-and-bind content living inside *our own* `PopupMenu`
  (not a second, separately-managed `QuickSettingsMenu` popup), there's
  no menu-manager conflict between "two popups open at once" — it's one
  menu with multiple sections.
- **Quick Settings / keyboard-layout / app-tray integration**:
  proxy-and-bind (Approach 4) for all three. No new
  NetworkManager/UPower/color-manager/input-source code; the extension
  only forwards activation and mirrors state.
- **Theming**: read `org.gnome.desktop.interface` `accent-color` and
  `color-scheme` via `Gio.Settings`, map to CSS custom values applied to
  the island's stylesheet, update live on `changed::accent-color` /
  `changed::color-scheme`.
- **Layout customization**: new gschema key(s) storing per-module
  visibility + order; `prefs.js` gains a reorderable `GtkListBox`-style
  list (standard Adwaita/GTK4 pattern) to edit them; `lib/notch.js` reads
  the setting to decide what to render and in what order. In-island
  drag-and-drop is a non-goal for this build (see above).
- **Fullscreen auto-hide**: island hides when the monitor it's on has a
  fullscreen window, same trigger condition the stock panel already uses
  internally — reuse that detection rather than reinventing fullscreen
  tracking (exact API left to the builder).
- **Idle clock**: reuse GNOME's own live-updating, correctly-localized
  clock source (the same `GnomeDesktop.WallClock` the stock date menu
  already binds to) rather than reimplementing date/time formatting.
- **Idle status glyphs** (network/volume/power/keyboard-layout/tray):
  same proxy-and-bind pattern — small custom icons bound to the real
  indicators' state, not redrawn from scratch logic.

## What's left to the builder

- Exact margin/radius/sizing numbers for the "floating with a gap" shape
  beyond what the mockup showed, and the open/close animation curve
  ("bounce" was the human partner's word, not a specified easing curve —
  pick something that reads as a bounce, e.g. an overshoot/back-ease,
  consistent with `St.Settings.animationsEnabled` conventions already
  used in the existing pill).
- Exact GNOME Shell 46 API for the proxy-and-bind mechanism: which
  signals/properties each `QuickSettingsItem`/toggle, the
  `g3kb-switch` indicator, and `ubuntu-appindicators`' `StatusNotifierItem`
  actors expose for activation-forwarding and state-binding. Verify
  whether depending on `g3kb-switch`'s specific actor is sound, or
  whether reading GNOME's own `Gio.Settings`-backed input-source list
  directly is more portable (it's a third-party extension, not GNOME
  core) — the builder's call.
- Exact mechanism for detecting monitor fullscreen state to drive
  auto-hide (reuse whatever the stock panel already hooks into).
- Verify empirically, in the nested test shell, that hiding `Main.panel`
  releases its reserved screen-edge space (struts/workarea) cleanly
  rather than leaving windows inset as if the panel were still there —
  this was flagged by review as worth confirming rather than assuming.
- Exact CSS custom-property mapping from GNOME's accent-color enum to
  concrete color values.
- New gschema key names/shape for per-module layout order and
  visibility.

## Calls made during review (flagged for the human partner, not asked as
## separate questions)

- Stock panel's left side (Activities/app menu): left untouched,
  out of scope — no complaint was raised about it.
- Stock date menu's calendar grid: deferred, not required for parity
  since notifications already have their own working path.
- Two popups "showing together" (media/notification card + Quick
  Settings) resolved structurally: both live inside one `PopupMenu` we
  own, not as two separately-managed top-level menus — avoids any
  `PopupMenuManager` conflict without needing a design choice from you.
- Whether hiding `Main.panel` cleanly releases its screen-edge
  reservation is a build-time correctness check, not a design decision —
  moved to "What's left to the builder" to verify empirically rather than
  asked as a question.
