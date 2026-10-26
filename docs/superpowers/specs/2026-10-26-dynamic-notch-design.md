# Dynamic Notch (GNOME Shell) — Design

## Intent & why

Recreate the core *behavior* of macOS `boring.notch` on Linux: a small pill
at the top of the screen that is normally decorative, and turns into a
useful live surface when something is happening — music playing, a
notification arriving. Not a port of any specific project; no Linux
equivalent of `boring.notch` exists (checked
GitHub/extensions.gnome.org — closest prior art is `NexNotch`, a tabbed
productivity-hub extension, and `MacPeek`, a purely decorative notch; both
GNOME Shell extensions, no KDE/wlroots equivalent found).

Target machine confirmed by inspection: Ubuntu 24.04 LTS, GNOME Shell 46.0,
X11 session. GNOME Shell extension is the only approach that gets system
integration (MPRIS, UPower, notifications) for free from inside the same
process, on both X11 and Wayland, without reimplementing a compositor
overlay layer.

## Goals

- A pill widget lives in the GNOME top bar, next to (not replacing) the
  clock.
- While media is playing (any MPRIS player — Spotify, browsers, VLC,
  etc.), the pill shows a compact "now playing" card on hover/click: art,
  title, artist, play/pause/prev/next, progress.
- New notifications mirror into the pill: clicking one activates its
  default action and dismisses it. Banner suppression is an opt-in
  preference (default off, so default notification behavior is
  unchanged).
- A preferences window (Adwaita) toggles each feature independently.
- No crashes, no leaked signal handlers, clean `disable()` (extension
  must be fully reversible — GNOME Shell extensions that leak on
  disable corrupt the shell session until logout).

## Amendment (2026-10-26): HUD dropped

The target machine turned out to be a desktop PC, not a laptop. Checked
directly rather than assumed: `upower -i /org/freedesktop/UPower/devices/DisplayDevice`
reports no real power supply (`power supply: no`, `unknown`, `0%`,
`battery-missing-symbolic` — no battery exists); `busctl --user introspect
org.gnome.SettingsDaemon.Power /org/gnome/SettingsDaemon/Power` shows
`Brightness` at `-1` (GNOME's "no backlight" sentinel); `/sys/class/backlight/`
is empty. Battery and brightness HUD events could never fire here, and the
remaining volume HUD would only duplicate GNOME's own native OSD. The HUD
goal, `lib/hudSource.js`, the `Notch.flashHud()` method, the `hud` state,
and the `hud-enabled` gschema key/prefs row are all dropped. Everything
below this point is left as the original design record except where a
later note flags the change.

## Non-goals (out of scope for this build)

- Volume/brightness/battery HUD (dropped — see the Amendment above).
- Calendar, weather, notes, pomodoro, file shelf, quick toggles dashboard
  (the `NexNotch`-style "productivity hub" layer). Explicitly deferred —
  this build is the Mac-notch *behavior*, not a dashboard.
- KDE Plasma / Hyprland / Sway support. GNOME Shell only.
- Camera-active indicator, AirDrop-style "sneak peek" animations specific
  to Apple hardware signals that don't exist on this machine.
- Packaging for extensions.gnome.org review (local install only, via
  `~/.local/share/gnome-shell/extensions/`).

## Anti-goals

- Must not touch or reorder GNOME's existing clock/indicators (additive
  only).
- Must not poll for MPRIS state (drains battery, feels laggy) — must be
  event-driven via D-Bus signals.
- Must not suppress real notification banners unless the user opts in.

## Constraints

- GNOME Shell 46.0 GJS (ESM-style imports, `extension.js` default export
  class per the 45+ extension API). `metadata.json` `shell-version`:
  `["46"]`.
- No GNOME Shell restart during iterative development — test in a nested
  Wayland session (`dbus-run-session -- gnome-shell --nested --wayland`)
  so the user's live X11 session is never disturbed. Restarting the real
  shell (Alt+F2, `r`) only happens once, at the end, with the user's
  explicit go-ahead.
- Pure logic (state machine, MPRIS metadata parsing, formatting) must be
  importable and testable outside GJS/St/Clutter, so it can run under
  plain `gjs` or `node` in a test script without a running Shell.

## Approaches considered

1. **Floating overlay actor** added directly to
   `Main.layoutManager.uiGroup`, manually positioned/sized/animated for
   the expanded state. Most visually authentic (can overlay fullscreen
   windows exactly like the real notch), but has to hand-roll input
   grabbing, escape-to-close, and stacking order — all things GNOME's
   own `PopupMenu` already solved correctly. Higher bug surface.
2. **Panel pill + `PopupMenu.PopupMenu` popup** (chosen). The pill is a
   normal `St.Button` added to `Main.panel._centerBox`; the expanded
   "now playing" / notification view is a `PopupMenu.PopupMenu`
   (or `PopupMenu.PopupMenuSection`) anchored to it — the exact mechanism
   Quick Settings and the date menu already use. Correct stacking,
   click-outside-to-close, and keyboard handling come for free.
3. **Separate GTK4 layer-shell app**, D-Bus-driven from the shell. Works
   across compositors, but on this single-GNOME-X11 machine it's pure
   overhead: a second process, IPC, and manual re-implementation of
   window-stacking/anti-click-through that the Shell extension API gives
   for free.

**Chosen: #2.** It is the only option that reuses GNOME's own vetted
popup/stacking code, which directly serves the "functionally correct, no
bugs" requirement, and it matches this machine exactly (GNOME Shell,
X11+Wayland-portable).

## Design decisions (locked)

- **Files** (under extension root
  `~/.local/share/gnome-shell/extensions/dynamic-notch@local/`):
  - `metadata.json` — uuid `dynamic-notch@local`, shell-version `["46"]`.
  - `extension.js` — `enable()`/`disable()`, owns one `Notch` instance.
  - `lib/notch.js` — `Notch` class: builds the pill, state machine
    (`idle | media | notification`), owns the `PopupMenu`.
  - `lib/mediaSource.js` — MPRIS wrapper over `Gio.DBusProxy`
    (`org.mpris.MediaPlayer2.Player`, found via
    `org.freedesktop.DBus.ListNames` filtered to
    `org.mpris.MediaPlayer2.*`). Emits `playback-changed`; methods
    `playPause()`, `next()`, `previous()`.
  - `lib/notificationMirror.js` — wraps `Main.messageTray`; emits
    `notification-added(notification)`; `dismissAndActivate(notification)`.
  - `lib/formatting.js` — pure functions (no GJS UI imports): time
    formatting (`ms -> "1:23"`), MPRIS metadata -> `{title, artist,
    artUrl}` normalization. This file is what gets unit-tested.
  - `prefs.js` — Adwaita `ExtensionPreferences` window: toggles
    `media-enabled`, `notifications-enabled`,
    `suppress-banners` (bound to the gschema below).
  - `schemas/org.gnome.shell.extensions.dynamic-notch.gschema.xml`.
  - `stylesheet.css`.
  - `tests/formatting.test.js` — plain-GJS test script for
    `lib/formatting.js`, run with `gjs tests/formatting.test.js`.
- **State machine** in `Notch`: `idle` is the default (small pill, just a
  shape, no popup). `media` wins while any MPRIS player is `Playing`.
  `notification` shows for 6s after a new notification if nothing is
  playing, then reverts.
- **Preferences default**: everything enabled except `suppress-banners`
  (off), so installing the extension cannot silently break existing
  notification behavior.

## What's left to the builder

- Exact pixel sizing/animation easing curves for the pill (within normal
  GNOME extension CSS/St.Settings.animationsEnabled conventions).
- Exact MPRIS player disambiguation when multiple players report
  `Playing` simultaneously (reasonable default: most-recently-changed
  wins).
