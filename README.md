# Dynamic Notch

A Mac-notch-style pill for the GNOME Shell top bar. Normally it's just a
small decorative shape; it becomes a live surface when something is
happening:

- **Media**: while any MPRIS player (Spotify, browsers, VLC, mpv, etc.) is
  playing, the pill shows a "now playing" card — art placeholder, title,
  artist, progress, and play/pause/previous/next controls that act on the
  real player.
- **Notifications**: new notifications mirror into the pill one at a time
  (~6s each, in order); clicking one runs its default action. Media always
  takes priority — a playing track is never pre-empted by a queued
  notification.
- **Preferences**: an Adwaita preferences window with three independent
  toggles — Media, Notifications, and Suppress default banners (off by
  default, so installing the extension doesn't change existing
  notification behavior unless you opt in).

Targets GNOME Shell 46. UUID: `dynamic-notch@local`.

## Install

```bash
unzip dynamic-notch@local.shell-extension.zip -d ~/.local/share/gnome-shell/extensions/dynamic-notch@local
gnome-extensions enable dynamic-notch@local
```

Or build the zip from this source tree and install it via the GNOME
Extensions app (`Install from file…`) or the CLI:

```bash
glib-compile-schemas schemas/
zip -r dynamic-notch@local.shell-extension.zip metadata.json extension.js prefs.js stylesheet.css lib schemas/*.xml schemas/gschemas.compiled
gnome-extensions install dynamic-notch@local.shell-extension.zip
```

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
the repo and test inside a nested GNOME Shell (never your live session):

```bash
glib-compile-schemas schemas/
mkdir -p ~/.local/share/gnome-shell/extensions
ln -sfn "$(pwd)" ~/.local/share/gnome-shell/extensions/dynamic-notch@local
dbus-run-session -- gnome-shell --nested --wayland &
sleep 6
gnome-extensions enable dynamic-notch@local
journalctl --user -b -n 50 _COMM=gnome-shell | grep -i dynamic-notch
pkill -f "gnome-shell --nested"
```

## Unit tests

Pure logic (time/metadata formatting, no Shell/St/Clutter imports) has a
plain-`gjs` test suite:

```bash
gjs -m tests/formatting.test.js
```

## Known limitation

MPRIS players generally don't emit a property-change signal on every
tick of playback position (only on play/pause/seek/track-change, per the
MPRIS spec) — the pill's progress bar/time only updates on those events,
so it can look frozen between them on a long-running track. This mirrors
the data the system actually publishes rather than polling for it, per
the "no polling" design decision.
