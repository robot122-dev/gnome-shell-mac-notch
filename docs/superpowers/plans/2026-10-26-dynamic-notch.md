# Dynamic Notch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a GNOME Shell 46 extension that adds a notch-style pill to the top bar: shows an MPRIS now-playing card, flashes volume/brightness/battery HUD events, and mirrors notifications — all togglable from an Adwaita preferences window.

**Architecture:** `St.Button` pill added to `Main.panel._centerBox` (next to, not replacing, the clock); a `PopupMenu.PopupMenu` anchored to the pill renders the expanded "media" / "notification" views; a small inline flash (no popup) renders "hud" events. Three source modules (`mediaSource`, `hudSource`, `notificationMirror`) each wrap one system integration (MPRIS/D-Bus, Shell-internal volume + D-Bus brightness/battery, `Main.messageTray`) and emit plain signals the `Notch` state machine consumes. All UI-free logic (time/metadata formatting) lives in `lib/formatting.js` so it can be unit-tested with plain `gjs`.

**Tech Stack:** GJS (GNOME Shell 46 extension API, ESM-style), St/Clutter/PopupMenu (Shell UI toolkit), GLib/Gio (`Gio.DBusProxy`), GSettings (gschema).

**Spec:** `docs/superpowers/specs/2026-10-26-dynamic-notch-design.md`

## Global Constraints

- `shell-version` in `metadata.json` must be exactly `["46"]`.
- No automated test may require a running GNOME Shell session; UI integration is verified manually in a **nested** session (`dbus-run-session -- gnome-shell --nested --wayland`), never the user's live X11 session, until the final manual sign-off task.
- `disable()` must leave zero actors in the panel and zero live signal connections/D-Bus subscriptions — every `connect()` in `enable()`/source constructors has a matching `disconnect()` in the mirrored teardown.
- Notification banner suppression defaults to **off** in the gschema.
- Pure logic (formatting/normalization) must have no `imports.gi`/St/Clutter import, so `tests/formatting.test.js` runs under plain `gjs` with no Shell process.

## Review Focus

- Two or more MPRIS players reporting `Playing` at once — the most-recently-changed one should win the media card, not whichever the proxy enumerates first. (Task 4)
- `disable()` called right after `enable()` (extension toggled off quickly, or Shell restarts) — must not leave stray actors/signal handlers; re-`enable()` afterward must work identically to a fresh load. (Task 3, Task 4, Task 5, Task 6)
- No MPRIS player on the bus at all (nothing playing, ever) — `mediaSource` must report an empty/idle state, not throw on proxy construction. (Task 4)
- Brightness D-Bus object absent (e.g. desktop without a backlight, or the proxy fails to appear) — `hudSource` must degrade to volume/battery-only, not crash the extension. (Task 5)
- A burst of several notifications within the same second — the notch must queue/show them without the state machine thrashing visibly (no multiple popups fighting, no dropped dismiss handling). (Task 6)

---

## Task 1: Extension scaffold

**Files:**
- Create: `metadata.json`
- Create: `extension.js`
- Create: `stylesheet.css`
- Create: `schemas/org.gnome.shell.extensions.dynamic-notch.gschema.xml`
- Create: `prefs.js`
- Create: `README.md`

**Interfaces:**
- Produces: a loadable extension with uuid `dynamic-notch@local`, an `enable()`/`disable()` pair in `extension.js` that do nothing yet but log `"dynamic-notch: enabled"` / `"dynamic-notch: disabled"`, and a gschema with keys `media-enabled` (bool, default `true`), `hud-enabled` (bool, default `true`), `notifications-enabled` (bool, default `true`), `suppress-banners` (bool, default `false`).

- [ ] **Step 1: Write `metadata.json`**

```json
{
  "uuid": "dynamic-notch@local",
  "name": "Dynamic Notch",
  "description": "Mac-notch-style media/HUD/notification pill for the top bar.",
  "shell-version": ["46"],
  "url": "",
  "settings-schema": "org.gnome.shell.extensions.dynamic-notch"
}
```

- [ ] **Step 2: Write the gschema** at `schemas/org.gnome.shell.extensions.dynamic-notch.gschema.xml` with the four boolean keys listed above (`id="org.gnome.shell.extensions.dynamic-notch"`, `path="/org/gnome/shell/extensions/dynamic-notch/"`).

- [ ] **Step 3: Compile and verify the schema**

Run: `glib-compile-schemas schemas/`
Expected: no output, and `schemas/gschemas.compiled` is created.

- [ ] **Step 4: Write `extension.js`** exporting the default `Extension` subclass (GNOME 45+ ESM extension API: `import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';`) with `enable()` and `disable()` logging via `console.log`.

- [ ] **Step 5: Write `prefs.js`** exporting the default `ExtensionPreferences` subclass with a `fillPreferencesWindow(window)` that adds one `Adw.PreferencesPage` with four `Adw.SwitchRow`s bound to the four gschema keys via `this.getSettings().bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT)`.

- [ ] **Step 6: Write `stylesheet.css`** with a `.dynamic-notch-pill` rule: fixed height matching the panel, rounded bottom corners (`border-radius: 0 0 14px 14px`), dark background, and a `.dynamic-notch-pill.expanded` variant for the hover/active width — exact values are the implementer's call.

- [ ] **Step 7: Install as a symlink and load in a nested session**

Run:
```bash
mkdir -p ~/.local/share/gnome-shell/extensions
ln -sfn "$(pwd)" ~/.local/share/gnome-shell/extensions/dynamic-notch@local
dbus-run-session -- gnome-shell --nested --wayland &
sleep 6
gnome-extensions enable dynamic-notch@local
journalctl --user -b -n 50 _COMM=gnome-shell | grep -i dynamic-notch
```
Expected: log lines `dynamic-notch: enabled` present, no `JS ERROR` lines mentioning `dynamic-notch`. Kill the nested session afterward (`pkill -f "gnome-shell --nested"`).

- [ ] **Step 8: Write `README.md`** with install/uninstall/nested-test instructions (reuse Step 7's commands).

- [ ] **Step 9: Commit**

```bash
git add metadata.json extension.js stylesheet.css schemas prefs.js README.md .gitignore
git commit -m "feat: extension scaffold with prefs and gschema"
```

---

## Task 2: Pure formatting/normalization logic

**Files:**
- Create: `lib/formatting.js`
- Test: `tests/formatting.test.js`

**Interfaces:**
- Produces: `formatTime(ms: number): string` (`0 -> "0:00"`, `83000 -> "1:23"`), `normalizeMetadata(mprisMetadata: object): {title: string, artist: string, artUrl: string|null}` reading the standard MPRIS keys (`xesam:title`, `xesam:artist` as string array joined with `", "`, `mpris:artUrl`), defaulting `title` to `"Unknown"` and `artist` to `""` when absent.

- [ ] **Step 1: Write the failing tests**

```javascript
// tests/formatting.test.js
import {formatTime, normalizeMetadata} from '../lib/formatting.js';

function assertEqual(actual, expected, label) {
    if (actual !== expected && JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`FAIL ${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
    print(`PASS ${label}`);
}

assertEqual(formatTime(0), '0:00', 'formatTime zero');
assertEqual(formatTime(83000), '1:23', 'formatTime 83s');
assertEqual(formatTime(3661000), '61:01', 'formatTime over an hour stays minutes:seconds');

assertEqual(
    normalizeMetadata({'xesam:title': {unpack: () => 'Song'}, 'xesam:artist': {unpack: () => ['A', 'B']}, 'mpris:artUrl': {unpack: () => 'file:///a.png'}}),
    {title: 'Song', artist: 'A, B', artUrl: 'file:///a.png'},
    'normalizeMetadata full'
);
assertEqual(
    normalizeMetadata({}),
    {title: 'Unknown', artist: '', artUrl: null},
    'normalizeMetadata empty'
);
```

(`unpack()` mirrors the shape of a real `GLib.Variant` from the MPRIS proxy, so the test fixture matches what `mediaSource.js` will actually pass in Task 4.)

- [ ] **Step 2: Run test to verify it fails**

Run: `gjs tests/formatting.test.js`
Expected: `FAIL` or import error (`lib/formatting.js` doesn't exist yet).

- [ ] **Step 3: Implement `lib/formatting.js`** with `formatTime` and `normalizeMetadata` as specified above (ESM `export function`).

- [ ] **Step 4: Run test to verify it passes**

Run: `gjs tests/formatting.test.js`
Expected: four `PASS` lines, exit code 0.

- [ ] **Step 5: Commit**

```bash
git add lib/formatting.js tests/formatting.test.js
git commit -m "feat: add pure formatting/metadata-normalization helpers"
```

---

## Task 3: Notch pill + idle state machine

**Files:**
- Create: `lib/notch.js`
- Modify: `extension.js` (instantiate/destroy `Notch` in `enable()`/`disable()`)

**Interfaces:**
- Consumes: nothing from earlier tasks (formatting is used starting Task 4).
- Produces: `class Notch` with `constructor(settings: Gio.Settings)`, `destroy(): void`. Internally exposes `setState(state: 'idle'|'media'|'notification', content?: Clutter.Actor): void` and `flashHud(kind: 'volume'|'brightness'|'battery', level: number): void` — both are called by later tasks' source modules, so their names/signatures are fixed now.

- [ ] **Step 1: Implement `Notch`**: in the constructor, create an `St.Button` styled `dynamic-notch-pill`, insert it into `Main.panel._centerBox` at index 0 (before the clock), create one `PopupMenu.PopupMenu(this._button, 0.5, St.Side.TOP)` added via `Main.panel.menuManager.addMenu()`, and wire the button's `clicked`/`enter-event` to toggle the menu open only when current state is `media` or `notification` (idle state has nothing to show, so clicking does nothing). `setState('idle')` closes and clears the menu. `destroy()` closes the menu, removes it from `menuManager`, destroys the button, and nulls all references.

- [ ] **Step 2: Wire into `extension.js`**: `enable()` creates `this._notch = new Notch(this.getSettings())`; `disable()` calls `this._notch.destroy(); this._notch = null;`.

- [ ] **Step 3: Verify in nested session**

Run the Step 7 commands from Task 1 (nested session + enable).
Expected: a small pill is visible left of the clock; clicking it does nothing (idle state, no popup); `gnome-extensions disable dynamic-notch@local` removes the pill with no `JS ERROR` in the log.

- [ ] **Step 4: Commit**

```bash
git add lib/notch.js extension.js
git commit -m "feat: add notch pill with idle-state popup menu scaffold"
```

---

## Task 4: MPRIS media source + media state

**Files:**
- Create: `lib/mediaSource.js`
- Modify: `lib/notch.js` (consume media-changed events, render the now-playing card)
- Modify: `extension.js` (own the `MediaSource` instance, respect `media-enabled`)

**Interfaces:**
- Consumes: `normalizeMetadata`, `formatTime` from `lib/formatting.js` (Task 2); `Notch.setState('media', content)` (Task 3).
- Produces: `class MediaSource` with `constructor()`, `destroy(): void`, and signal `'playback-changed'` emitted with `(title: string, artist: string, artUrl: string|null, status: 'Playing'|'Paused'|'Stopped', positionMs: number, lengthMs: number)` or with `status === 'Stopped'`/no args when nothing is playing. Methods `playPause(): void`, `next(): void`, `previous(): void` act on whichever player last reported `Playing` (most-recently-changed wins per Review Focus).

- [ ] **Step 1: Implement `MediaSource`**: on construction, call `Gio.DBus.session.call` for `org.freedesktop.DBus.ListNames`, filter names starting with `org.mpris.MediaPlayer2.`, and for each create a `Gio.DBusProxy` for `org.mpris.MediaPlayer2.Player` at path `/org/mpris/MediaPlayer2`, subscribing to `g-properties-changed` to track `PlaybackStatus`/`Metadata`/`Position`. Also watch `org.freedesktop.DBus` `NameOwnerChanged` to pick up players that start after the extension loads. Track "most recently changed" player by timestamp on every properties-changed event; re-emit `playback-changed` using `normalizeMetadata`/the current `PlaybackStatus` of that player. `playPause`/`next`/`previous` call the matching MPRIS method (`Play`/`Pause`/`PlayPause`/`Next`/`Previous`) on that same proxy.

- [ ] **Step 2: Modify `Notch`**: add `onMediaChanged(title, artist, artUrl, status, positionMs, lengthMs)` — builds/updates a `PopupMenu.PopupBaseMenuItem`-free custom `St.BoxLayout` (art `St.Icon`/`St.Widget` placeholder, title/artist `St.Label`s, a progress `St.Slider`-less bar using `St.Widget` width, three `St.Button`s calling back into `MediaSource`) and calls `this.setState('media', card)` when `status === 'Playing'`, or `this.setState('idle')` when `status === 'Stopped'` (or no player at all).

- [ ] **Step 3: Wire into `extension.js`**: when `settings.get_boolean('media-enabled')`, construct `MediaSource`, connect `'playback-changed'` to `notch.onMediaChanged`; on `disable()`, disconnect and `destroy()` it before the notch itself.

- [ ] **Step 4: Verify in nested session**

Run: start a player inside the nested session (e.g. `mpv --no-video some.mp3` or any app exposing MPRIS), then enable the extension.
Expected: pill grows/shows the media card with real title/artist while playing; play/pause/next/previous buttons control the real player; stopping playback reverts the pill to idle.

- [ ] **Step 5: Verify disable/re-enable leaves no leak**

Run: `gnome-extensions disable dynamic-notch@local && gnome-extensions enable dynamic-notch@local` while a player is active.
Expected: no `JS ERROR`/`JS WARNING` in `journalctl --user -b _COMM=gnome-shell`, and the media card reappears correctly (confirms the Review Focus "disable right after enable" case).

- [ ] **Step 6: Commit**

```bash
git add lib/mediaSource.js lib/notch.js extension.js
git commit -m "feat: add MPRIS now-playing card to the notch"
```

---

## Task 5: Volume/brightness/battery HUD

**Files:**
- Create: `lib/hudSource.js`
- Modify: `lib/notch.js` (implement `flashHud`)
- Modify: `extension.js` (own `HudSource`, respect `hud-enabled`)

**Interfaces:**
- Consumes: `Notch.flashHud(kind, level)` (Task 3).
- Produces: `class HudSource` with `constructor()`, `destroy(): void`, signal `'hud-event'` emitted with `(kind: 'volume'|'brightness'|'battery', level: number)` where `level` is `0..1`.

- [ ] **Step 1: Implement volume watching**: import the Shell's own `Volume` module (`import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';`), get `Volume.getMixerControl()`, connect to its `'output-update'` signal (or the control's default sink stream `'notify::volume'`), compute `level = stream.volume / stream.get_volume_max_norm... `-equivalent normalized 0..1, emit `'hud-event'('volume', level)`.

- [ ] **Step 2: Implement brightness watching**: create a `Gio.DBusProxy` for `org.gnome.SettingsDaemon.Power` at `/org/gnome/SettingsDaemon/Power`, interface `org.gnome.SettingsDaemon.Power.Screen`; if proxy construction/`g-name-owner` fails or the `Brightness` property is absent, log once and skip brightness entirely (no crash — Review Focus item). On `g-properties-changed` for `Brightness`, emit `'hud-event'('brightness', brightness / 100)`.

- [ ] **Step 3: Implement battery watching**: `Gio.DBusProxy` for `org.freedesktop.UPower` at `/org/freedesktop/UPower/devices/DisplayDevice`; on `g-properties-changed` for `State` or `Percentage`, emit `'hud-event'('battery', percentage / 100)`.

- [ ] **Step 4: Implement `Notch.flashHud(kind, level)`**: if current state is `idle`, temporarily swap the pill's content for an icon (map `kind` to a symbolic icon name: `audio-volume-high-symbolic`/`display-brightness-symbolic`/`battery-good-symbolic`) plus a short level bar, then revert to the previous content after 1.2s via `GLib.timeout_add`; store the timeout id and clear/replace it if another HUD event arrives before it fires (no stacked timeouts). If current state is `media`/`notification`, skip the flash entirely rather than interrupting it (per the design: HUD never replaces a real state).

- [ ] **Step 5: Wire into `extension.js`**: when `settings.get_boolean('hud-enabled')`, construct `HudSource`, connect `'hud-event'` to `notch.flashHud`; disconnect/`destroy()` on `disable()`.

- [ ] **Step 6: Verify in nested session**

Run: inside the nested session, change volume (`pactl set-sink-volume @DEFAULT_SINK@ +5%`) and check `journalctl` for the SettingsDaemon/UPower proxies.
Expected: pill flashes the volume icon+level for ~1.2s then reverts; no `JS ERROR` when run on hardware/VM without a brightness proxy (brightness HUD simply never fires, per Step 2's degrade path).

- [ ] **Step 7: Commit**

```bash
git add lib/hudSource.js lib/notch.js extension.js
git commit -m "feat: add volume/brightness/battery HUD flash"
```

---

## Task 6: Notification mirroring + preferences wiring

**Files:**
- Create: `lib/notificationMirror.js`
- Modify: `lib/notch.js` (notification state rendering + queueing)
- Modify: `extension.js` (own `NotificationMirror`, respect `notifications-enabled`/`suppress-banners`, re-read all four settings live via `settings.connect('changed::key', ...)`)

**Interfaces:**
- Consumes: `Notch.setState('notification', content)` (Task 3).
- Produces: `class NotificationMirror` with `constructor(suppressBanners: boolean)`, `destroy(): void`, `setSuppressBanners(value: boolean): void`, signal `'notification-added'` emitted with `(notification: MessageTray.Notification)`.

- [ ] **Step 1: Implement `NotificationMirror`**: connect to `Main.messageTray.connect('source-added', ...)`, and for each source connect to its `'notification-added'` signal, re-emitting this class's own `'notification-added'` with the `Notification` object. When `suppressBanners` is true, set `notification.acknowledged = true` (or the Shell-version-correct banner-suppression flag) so the default banner is skipped while the notification still exists for the mirror to show. Keep a `Map` of connected source ids so `destroy()` can disconnect every one (no leaked per-source handlers — Review Focus item).

- [ ] **Step 2: Implement notification queueing in `Notch`**: hold an internal array of pending notifications; `onNotificationAdded(notification)` pushes to the array and, if current state is `idle`, calls `setState('notification', <card for queue[0]>)` and starts a 6s `GLib.timeout_add` to advance to the next queued one (or back to `idle` if the queue drains) — guarantees a burst of notifications is shown one at a time instead of racing popups (Review Focus item). Clicking the rendered card calls `notification.activate()` (default action) and removes it from the queue, advancing immediately.

- [ ] **Step 3: Wire preferences live-reload in `extension.js`**: on `enable()`, read all four settings once to decide which sources to construct, and `connect('changed::...')` on each key to construct/destroy the matching source or call `NotificationMirror.setSuppressBanners()` without requiring the user to disable/re-enable the extension.

- [ ] **Step 4: Verify in nested session**

Run: `notify-send "Test 1" "body"` three times in quick succession inside the nested session.
Expected: pill shows one notification at a time for ~6s each, in order, clicking advances immediately; toggling `suppress-banners` off/on in the prefs window (`gnome-extensions prefs dynamic-notch@local`) changes whether `notify-send`'s own banner also appears.

- [ ] **Step 5: Commit**

```bash
git add lib/notificationMirror.js lib/notch.js extension.js
git commit -m "feat: mirror notifications into the notch with live prefs reload"
```

---

## Task 7: Final integration pass and packaging

**Files:**
- Modify: `extension.js` (final review of teardown ordering)
- Create: `.gitignore` (if not already added in Task 1)
- Modify: `README.md` (finalize install/usage section)

**Interfaces:**
- Consumes: all prior tasks' public classes.
- Produces: a zip installable via GNOME Extensions app/`gnome-extensions install`.

- [ ] **Step 1: Full nested-session walkthrough**: enable the extension, exercise media + HUD + notifications together (play music, change volume mid-notification-queue, toggle prefs), confirm no state fights (media should always win over a queued notification per the design's state priority) and no `journalctl` errors across a full `disable()`/`enable()` cycle.

- [ ] **Step 2: Run the unit test**

Run: `gjs tests/formatting.test.js`
Expected: all `PASS`, exit code 0.

- [ ] **Step 3: Package**

Run: `(cd /home/vadim/gnome-dynamic-notch && zip -r dynamic-notch@local.shell-extension.zip metadata.json extension.js prefs.js stylesheet.css lib schemas/*.xml schemas/gschemas.compiled)`
Expected: zip created, under a few hundred KB.

- [ ] **Step 4: Finalize README** with: what it does, the feature toggles, install (`gnome-extensions install dynamic-notch@local.shell-extension.zip`), and the one remaining manual step — the user restarting the real GNOME Shell (Alt+F2, `r`, on X11) or logging out/in, which this plan does **not** do automatically on the live session.

- [ ] **Step 5: Commit**

```bash
git add README.md .gitignore dynamic-notch@local.shell-extension.zip
git commit -m "chore: finalize README and package extension zip"
```
