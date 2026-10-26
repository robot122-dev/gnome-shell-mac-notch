Commit: 00890879349864300912254a2a13794fd95d745d
Scenario: notification
What changed: This is a real fix attempt, not pure diagnostics (though
debug logging is still in place). Across three straight rounds
(aa75416, 6a8dd34, 34e47dc), execution consistently stopped at the exact
same statement inside `onNotificationAdded()` —
`notification.connect('destroy', ...)` — with no exception reaching a
try/catch wrapped around the whole method body, and no log line firing
after it either. Rather than theorize further about why that call
behaves this way, scoped the try/catch tightly around just that one
call + its bookkeeping (`this._notificationDestroyIds.set(...)`), so a
problem there gets logged but can no longer prevent the rest of the
method — pushing to the queue and calling `_showNextNotification()` —
from running. Destroy-tracking is a defensive nice-to-have (notice if a
source withdraws a notification mid-queue); actually showing the
notification is the real feature, and it must not depend on that
succeeding.

What to check:
1. Reload the extension (disable/enable — no Shell restart needed).
2. `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG'` (or
   capture afterward).
3. With the mouse away from the pill, run
   `notify-send "Isolated fix test" "body"` once.
4. Does the pill now visibly expand into the notification card within a
   few seconds? (This is the actual thing we're trying to fix.)
5. Send a quick burst of 2-3 `notify-send` calls — do they show one at a
   time (~6s each) in order?
6. Transcribe the `dynamic-notch DEBUG: ...` lines into Notes either
   way — if the fix works, we should finally see "destroy-tracking
   connect() succeeded" OR the "threw (continuing without it)" line,
   immediately followed by "queue pushed, ...", "calling
   _showNextNotification()", and then the earlier-confirmed
   `_showNextNotification`/`setState`/`_menu.open()` log chain all the
   way through.
7. `journalctl --user -b | grep -i dynamic-notch` otherwise clean
   (no unrelated JS ERROR/WARNING).

If the pill now shows notifications correctly, mark Verdict PASS for
this scenario (first real PASS on the notification path) and note
whether the "connect() threw" or "connect() succeeded" branch is the
one that actually fired — that tells us whether to keep investigating
the exact cause or just leave this defensive scoping as the permanent
fix. If it still doesn't show, FAIL with whatever new log line appears
(or doesn't).
