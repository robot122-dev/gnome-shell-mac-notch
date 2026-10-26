Commit: aa754164dd82ab5568e8b82dd457a011e8092dcf
Scenario: notification
What changed: Temporary diagnostic-only commit, no behavior change beyond
logging. Added `console.log('dynamic-notch DEBUG: ...')` lines at every
handoff point in the notify-send → pill chain:
- `NotificationMirror` constructor: how many sources `getSources()` sees
  at construction, and their titles.
- Every `source-added` signal firing (and its source's title).
- `_addSource()` being called (title + whether already tracked).
- Every per-source `notification-added` signal firing (notification
  title).
- `NotificationMirror._onNotificationAdded()` running, and how many
  listeners it has.
- `Notch.onNotificationAdded()` running, with the notification title and
  the pill's current `this._state`.

The gate removed in 08fea60 didn't fix the symptom (confirmed by your
last result), and journalctl shows no errors either, so the break is
somewhere in this chain and the only way to localize it without
guessing is to watch it fire for real.

What to check:
1. Reload the extension (disable/enable) so this build is live.
2. Run: `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG'`
   (or capture the relevant window afterward with `journalctl --user -b`)
   in one terminal.
3. In another, with the mouse away from the pill, run
   `notify-send "Diag test" "body"` once.
4. Paste (or closely transcribe) every `dynamic-notch DEBUG: ...` line
   that appears, in order, into this result's Notes — including the
   case where NONE appear at all (that itself is the answer: it means
   `source-added`/`getSources()` never saw notify-send's source).
5. Also note: does the usual GNOME banner still appear for this
   notify-send call (as before)?

No PASS/FAIL judgment needed on functionality this round — mark Verdict
as FAIL (nothing user-facing was fixed yet) and put the captured log
lines + banner observation in Notes. That's enough for the next round to
pinpoint the actual defect.
