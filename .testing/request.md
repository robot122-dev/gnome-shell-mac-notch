Commit: d7e3348629728fbbf32610560728f4ba810a1de6
Scenario: full
What changed: (unchanged — see the result file's history for the full
description) `setState()` opens the notch's popup menu itself whenever it
sets non-idle content, instead of relying on the pill's hover handler.

Status from the last two rounds: media auto-open (PASS, screenshot-
confirmed), idle collapse (PASS, screenshot-confirmed), journalctl clean
(PASS, three rounds running). Two items are still open — both because
automated tooling kept hitting real obstacles (an unrelated window with
personal content covering the capture area twice; synthetic input
(xdotool) raised an unrelated window once before). Rather than retrying
the same automated approach a third time, this request narrows to just
these two, and a quick manual look by the human partner is the simplest
way to close them out — no scripted screenshot/input needed.

What to check (either the testing agent or the human partner directly):
- Run `notify-send "Test" "body"` with the mouse away from the pill —
  does the pill visibly expand into the notification card within a few
  seconds, same as the already-confirmed media card? (Mechanically it's
  the same `setState('notification', content)` call the media case
  already confirmed, just needs one direct look to close the gap.)
- With a card showing (media or notification), click the pill once —
  does the menu close? Click again — does it reopen? And with the pill
  idle (nothing showing), does a click do nothing (no empty popup)? A
  real mouse click by the human partner is preferred over synthetic
  input for this.

If both check out, this commit's fix can be marked PASS; if either
doesn't, please describe exactly what was observed instead (Notes field)
so it can be fixed and re-requested.
