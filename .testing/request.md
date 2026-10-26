Commit: d7e3348629728fbbf32610560728f4ba810a1de6
Scenario: full
What changed: (unchanged since the last request on this commit — see prior
result file for the full description) `setState()` now opens the notch's
popup menu itself whenever it sets non-idle (media/notification) content,
instead of relying on the pill's `enter-event` hover handler to reveal
already-populated content.

Re-request after a FAIL verdict that was inconclusive, not a confirmed
defect: the previous attempt tried to catch the pill mid-expansion inside
a ~1s window via screenshot, which the available tooling (no working
screenshot path on Wayland; X11 `import -window root` timing) couldn't
reliably hit, and stopped synthetic click-testing (xdotool) after it
raised an unrelated on-screen window. Adjusting the checklist below to be
achievable with those constraints — the underlying behavior being checked
is unchanged.

What to check:
- With the mouse resting away from the pill, start a track in an
  MPRIS-capable player (e.g. `mpv --no-video`). Take a screenshot at a
  fixed delay of 3-4s after playback starts (not racing a 1s window) —
  the pill must be expanded into the now-playing card by then, with no
  hover or click having happened.
- With the mouse away from the pill, run `notify-send "Test" "body"`.
  Take a screenshot 3-4s later — the pill must be expanded into the
  notification card.
- Clicking the pill to toggle the menu open/closed, and idle-click doing
  nothing: please do NOT use synthetic input tools (xdotool or similar)
  for this — on this run that raised an unrelated window. If you (the
  human partner) can manually click the pill once while a card is showing
  (expect it to close) and once more (expect it to reopen), and once
  while idle (expect nothing to happen), note the observed result;
  otherwise mark these two as skipped rather than forcing synthetic input.
- Stopping playback with no notification queued collapses the pill back
  to idle on its own (no click needed) — a screenshot a few seconds after
  stopping is enough, no tight timing required.
- `journalctl --user -b | grep -i dynamic-notch` shows no JS ERROR/JS
  WARNING across the whole scenario (this already passed last run; just
  confirm it still holds).
