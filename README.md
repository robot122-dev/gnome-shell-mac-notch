# Dynamic Notch

Replaces the GNOME Shell top bar with a floating, Mac-notch-style **island**
centered at the top of the screen. The stock panel (`Main.panel`) is hidden
entirely while the extension is enabled; the island takes over its job and
adds a few of its own:

- **Idle row**: the collapsed island shows a compact status strip — clock,
  the real status-area glyphs (network, volume, battery, night light,
  rfkill, …), the keyboard-layout indicator (when more than one input
  source is configured), and any extra tray icons (AppIndicators, VPN
  clients, etc.). Each glyph is a live, read-only proxy of the real GNOME
  indicator, and the keyboard/tray glyphs are clickable, opening the real
  indicator's own flyout.
- **Quick Settings, proxied**: hovering or clicking the island opens a
  popup containing a rebuilt Quick Settings section — simple toggles
  (dark style, airplane mode, …), the volume/brightness sliders, and
  menu-backed tiles (network, Bluetooth, power profile, …). Every proxy
  tile forwards activation to the real Quick Settings item and mirrors its
  visual state one-way, so it can never desync from the real toggle no
  matter how it's clicked; a menu-backed tile (e.g. the network hero tile)
  opens the **real** native flyout rather than reimplementing it. The first
  two menu-backed tiles sit side by side under the media card; any further
  ones (power profile, extra VPNs, …) are compact tiles in the toggle row
  that show the item's current value (e.g. "Balanced") instead of its name.
  A footer
  row of round Lock / Power / Settings buttons proxies GNOME's own items
  the same way (Power opens the real power-off/restart/log-out flyout).
- **Media**: while any MPRIS player (Spotify, browsers, VLC, mpv, etc.) is
  playing, the island shows a "now playing" card — art placeholder, title,
  artist, a progress bar, and play/pause/previous/next controls that act on the
  real player.
- **Notifications**: new notifications mirror into the island one at a
  time (~6s each, in order); clicking one runs its default action. Media
  always takes priority — a playing track is never pre-empted by a queued
  notification.
- **Theming**: the island reads the system's accent color and light/dark
  style (`org.gnome.desktop.interface`'s `accent-color`/`color-scheme`)
  live, and re-themes itself whenever either changes. On GNOME Shell 46
  specifically, `accent-color` doesn't exist as a schema key yet (it
  shipped in a later GNOME release) — the theme watcher detects this and
  falls back to a fixed blue accent rather than crashing.
- **Bounce-open animation**: opening the island's popup scales it in from
  85% with an overshooting ease (`EASE_OUT_BACK`) while fading in
  opacity; closing reverses with a quicker, non-overshooting ease. This
  never touches the island's own permanent idle-row container, only the
  popup content.
- **Fullscreen behavior**: the island auto-hides whenever a window goes
  fullscreen on its monitor, mirroring the stock panel's existing
  behavior (via `Main.layoutManager`'s `trackFullscreen` chrome option).
- **Preferences**: an Adwaita preferences window
  (`gnome-extensions prefs dynamic-notch@local`) with three independent
  toggles — Media, Notifications, and Suppress default banners (on by
  default, since the island is the primary notification surface now —
  turn it off to keep seeing the stock GNOME banners alongside it) — plus
  an "Idle row layout"
  group listing all four idle-row modules (Clock, Status icons, Keyboard
  layout, Tray icons), each with up/down buttons to reorder it and a
  switch to show/hide it. These settings apply live, without needing to
  disable/re-enable the extension.

Targets GNOME Shell 46. UUID: `dynamic-notch@local`.

## Appearance

The island draws its glyphs with the icon set from the design mockup
(`icons/dn-*-symbolic.svg`; real GNOME icons without a counterpart are shown
as-is) and sets its text in the mockup's typography: font stack
`Inter, Ubuntu Sans, Cantarell, sans-serif`, semi-bold clock, small bold
keyboard-layout badge, bold media title over a regular artist line. Inter is
optional and not bundled: install it system-wide to get it, otherwise the
next available font in the stack is used (Ubuntu Sans on Ubuntu). Sizes
follow the Shell's text scaling. The mockup's uppercase micro-labels are not
reproduced, because St ignores `text-transform` (the keyboard-layout badge
is upper-cased in code). St caches icon textures by
file path, so an edited `icons/*.svg` only shows after a Shell restart.

## What's deferred

Explicitly out of scope for this build (see
`docs/superpowers/specs/2026-10-26-dynamic-notch-panel-replacement-design.md`'s
Non-goals), so a future reader isn't surprised they're missing:

- **An AI-avatar idle/expanded state** — a pixel-art avatar reflecting
  status/current task, raised by the human partner as a future idea. Not
  started; would need its own design pass.
- **Live drag-and-drop rearranging directly inside the island.** Layout
  customization (module order/visibility) lives in the preferences window
  only, via up/down buttons — not full drag gestures, and not editable
  from the island itself.

## Install

Build the zip from the current source tree (always rebuild it after pulling
changes — an old zip lying around will install a stale, possibly broken
build) and install it via the GNOME Extensions app (`Install from file…`) or
the CLI:

```bash
glib-compile-schemas schemas/
rm -f dynamic-notch@local.shell-extension.zip
zip -r dynamic-notch@local.shell-extension.zip metadata.json extension.js prefs.js stylesheet.css lib icons/*.svg schemas/*.xml schemas/gschemas.compiled
gnome-extensions install --force dynamic-notch@local.shell-extension.zip
```

(Equivalently, copy those same files — `metadata.json extension.js prefs.js
stylesheet.css lib/ icons/ schemas/` with the compiled schema — into
`~/.local/share/gnome-shell/extensions/dynamic-notch@local/`.)

**After installing, GNOME Shell needs to pick up the new extension once:**
restart the Shell (X11: `Alt+F2`, type `r`, Enter) or log out and back in
(required on Wayland, where the Shell can't restart in place). This is the
one manual step this project does not do automatically — your live
session is never touched by anything else here.

Then enable it (if not already) and open preferences:

```bash
gnome-extensions enable dynamic-notch@local
gnome-extensions prefs dynamic-notch@local
```

## Uninstall

```bash
gnome-extensions disable dynamic-notch@local
rm -rf ~/.local/share/gnome-shell/extensions/dynamic-notch@local
```

## Development: run from source / test in a nested session

For iterating on the source without touching your real session, symlink
the repo and test inside a nested GNOME Shell (never your live session).
Because the island replaces the real panel and proxies real Quick
Settings/status-area objects, the most reliable way to drive and inspect
it is `org.gnome.Shell.Eval` over D-Bus (enabled via `--unsafe-mode`),
rather than relying on screen-scraping a nested compositor window:

```bash
glib-compile-schemas schemas/
mkdir -p ~/.local/share/gnome-shell/extensions
ln -sfn "$(pwd)" ~/.local/share/gnome-shell/extensions/dynamic-notch@local

dbus-run-session -- sh -c \
  'echo $DBUS_SESSION_BUS_ADDRESS > /tmp/dbus-addr.txt; \
   exec gnome-shell --nested --wayland --unsafe-mode' \
  > /tmp/nested-shell.log 2>&1 &

export DBUS_SESSION_BUS_ADDRESS=$(cat /tmp/dbus-addr.txt)
gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
  --method org.gnome.Shell.Eval \
  'global.settings.set_strv("enabled-extensions", ["dynamic-notch@local"])'

# Inspect live state, e.g.:
gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
  --method org.gnome.Shell.Eval \
  'Main.extensionManager.lookup("dynamic-notch@local").state'

grep -i "dynamic-notch\|JS ERROR" /tmp/nested-shell.log
pkill -f "gnome-shell --nested"
```

`enabled-extensions` and the extension's own GSettings schema are backed
by the same dconf database your real session uses, so writes made this
way are not isolated from your live session by default — set
`GSETTINGS_BACKEND=memory` on the `dbus-run-session` invocation above to
keep every setting written during a nested-session test (enabled state,
`module-order`, `hidden-modules`, …) purely in that process's memory
instead.

## Unit tests

Pure logic (time/metadata formatting, accent-color mapping, module-order
merging, the Shell-independent classifier/layout/role functions, no
Shell/St/Clutter imports otherwise) has a `gjs` ES-module test suite:

```bash
for f in tests/*.test.js; do gjs -m "$f" || echo "FAILED: $f"; done
```

`panelIndicatorProxy.test.js` and `quickSettingsProxy.test.js` each log one
expected `Gjs-Console-CRITICAL` line ("failed to load Main") when run this
way — the rest of those files' exports need a running Shell and are only
testable live; this is noise, not a failure.

## Known limitations

- MPRIS players generally don't emit a property-change signal on every
  tick of playback position (only on play/pause/seek/track-change, per the
  MPRIS spec) — the media card's progress bar only updates on those
  events, so it can look frozen between them on a long-running track. This
  mirrors the data the system actually publishes rather than polling for
  it, per the "no polling" design decision.
- The Quick Settings tiles follow the real Quick Settings items'
  visibility: a tile only exists while GNOME itself shows that item (no
  Wi-Fi tile without a Wi-Fi device, …). GNOME fills those items in
  asynchronously after login, so the whole Quick Settings section is
  rebuilt (once per burst) whenever any real item's visibility changes or
  an item is added/removed — which also makes hot-plugged hardware appear.
  A rebuild closes a real flyout that was open from one of the old tiles.
- The idle row's tray-icon glyphs are built once, from a snapshot of the
  real status area taken at `enable()` time. An indicator that registers
  later — for example from a third-party extension that itself loads after
  this one — won't appear until the next disable/enable cycle.
- `suppress-banners` can't catch a notification *update* that reuses the
  same id (apps that reissue a progress/count notification with the same
  `replaces-id`, e.g. a download tracker). GNOME's own message tray resets
  that notification's internal "already shown" flag the moment it's
  updated, through a path its own permanently-connected listener reacts to
  synchronously before this extension — or any other extension — ever
  gets a chance to intervene. Fixing it would mean reimplementing or
  monkey-patching GNOME's own notification/message-tray logic, which is
  out of scope here. A plain one-shot notification (the common case) is
  unaffected.
