Commit: 34e47dc4059bca0cd2c7e7592494cba039bf15e6
Scenario: notification
What changed: Diagnostic-only, one level finer than the last round. Your
6a8dd34 capture showed both notifications cutting off exactly at
`Notch.onNotificationAdded`'s entry log (`state=idle`), with none of
`_showNextNotification`'s own logs firing — so the break is inside
`onNotificationAdded()`'s body itself, between that entry log and the
`if (this._state === 'idle')` branch a few lines later. Split every
statement in that method into its own log line:
- after `notification.connect('destroy', ...)` succeeds
- after `this._notificationDestroyIds.set(...)` succeeds
- after `this._notificationQueue.push(...)`, with the new queue length
- right before the `state === 'idle'` check, printing the actual state
- then either "calling _showNextNotification()" + "returned" on the
  idle branch, or "deferring" on the other branch
All wrapped in a try/catch that force-logs any exception (message +
stack) with our tag before re-throwing, so a thrown error here is
impossible to miss even if nothing showed up as a plain JS ERROR before.

What to check:
1. Reload the extension (disable/enable — no Shell restart needed, the
   cache issue stays resolved per the last two rounds).
2. `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG'` (or
   capture afterward via `journalctl --user -b`/`--since`).
3. With the mouse away from the pill, run
   `notify-send "Trace inside handler" "body"` once.
4. Transcribe every `dynamic-notch DEBUG: ...` line that appears, in
   order, into Notes — this should now show exactly which statement is
   the last one to log, or an explicit thrown-exception line with its
   message and stack.

Mark Verdict FAIL again (still diagnostic) and put the full captured
sequence in Notes, however far it gets this time.
