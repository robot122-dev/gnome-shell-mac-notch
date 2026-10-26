Commit: d7e3348629728fbbf32610560728f4ba810a1de6
Scenario: full
What changed: `lib/notch.js`'s `setState()` used to only populate the popup
menu's content, relying on the pill's `enter-event` (mouse hover) handler to
actually open the menu — so a notification or now-playing card could arrive
while the mouse was elsewhere and sit invisible until the user happened to
hover or click the pill. `setState()` now calls `this._menu.open()` itself
whenever it sets non-idle content, and the `enter-event` handler is removed
entirely (clicking the pill still toggles the menu manually once it has
content). This is the only functional change in this commit; no Quick
Settings/panel-replacement work is part of this task (that plan was removed
from the repo as scope creep in the prior commit on this branch).

What to check:
- With the mouse resting somewhere away from the pill (not hovering it),
  start a track in an MPRIS-capable player (e.g. `mpv --no-video`) — the
  pill must expand into the now-playing card within ~1s on its own, with no
  hover or click required.
- With the mouse away from the pill, run `notify-send "Test" "body"` — the
  pill must expand into the notification card within ~1s on its own, same
  no-hover requirement.
- Clicking the pill while it is showing a card still toggles the popup
  closed, and clicking again reopens it (manual toggle still works).
- Clicking the pill while idle (nothing playing, no notification) does
  nothing — no empty popup appears.
- Stopping playback with no notification queued collapses the pill back to
  idle (popup closes on its own).
- `journalctl --user -b | grep -i dynamic-notch` shows no `JS ERROR`/`JS
  WARNING` across the whole scenario, including a `disable()`/`enable()`
  cycle while a notification is mid-display.
