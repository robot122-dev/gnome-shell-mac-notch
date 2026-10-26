Commit: 445406099347eea8d1630cdf33ec312d223340a4
Scenario: notification
What changed: Real fix attempt, based on the most decisive finding yet
(6964253): execution genuinely halts synchronously right after
`onNotificationAdded()`'s entry log, confirmed via an independent
file-based side channel (not a console.log/journald artifact, not a
thrown exception — five straight rounds of restructuring the code there
never moved the cutoff). That points at something about the specific
nested call stack this method runs on (a notification Source's own
'notification-added' GObject signal → `NotificationMirror`'s manual
listener loop → this method), not the method's own logic.

`onNotificationAdded()` now does only the entry log synchronously, then
wraps all the real work (destroy-tracking connect, queueing, and
`_showNextNotification()`) in `GLib.idle_add(GLib.PRIORITY_DEFAULT, () =>
{...})` — deferring it to the next GLib main-loop iteration, which runs
on a fresh call stack outside whatever was happening in the original
one. This sidesteps the problem rather than trying to out-guess its
cause further.

What to check:
1. Reload the extension (disable/enable).
2. `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG'` (or
   capture afterward).
3. With the mouse away from the pill, run
   `notify-send "Idle-add fix test" "body"` once.
4. **Does the pill now visibly expand into the notification card** within
   a second or two (idle_add callbacks run essentially immediately, on
   the next loop iteration — this is not a long delay)?
5. Send a quick burst of 2-3 `notify-send` calls — do they show one at a
   time (~6s each) in order?
6. Transcribe the `dynamic-notch DEBUG: ...` lines into Notes — this
   should finally show "deferred work running, title=..." immediately
   after the entry log, followed by the previously-confirmed
   `_showNextNotification`/`setState`/`_menu.open()` chain all the way
   through.
7. `journalctl --user -b | grep -i dynamic-notch` otherwise clean.

If the pill now shows notifications correctly (single + burst), mark
Verdict **PASS** — this would be the first real pass on the
notification path, and the whole notch-pill fix (auto-open +
notification mirroring) would be done. If it still doesn't show, FAIL
with whatever new log line (or lack of one) appears this time.
