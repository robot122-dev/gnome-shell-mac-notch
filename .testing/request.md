Commit: e42ac69159f1790542bf061412ee8cfae5ec041f
Scenario: notification
What changed: Based directly on your 4454060 finding — the idle_add
deferral placed *inside* `onNotificationAdded()` never even got called,
because the method's synchronous body halts right after its first
statement (before reaching the idle_add scheduling call itself). So the
deferral needed to happen one level up, at the point where the method
is *invoked*, not inside it.

- `extension.js`'s `'notification-added'` listener (in
  `_createNotifications()`) now does `GLib.idle_add(GLib.PRIORITY_DEFAULT,
  () => { this._notch.onNotificationAdded(notification); return
  GLib.SOURCE_REMOVE; })` instead of calling
  `this._notch.onNotificationAdded(notification)` directly. Added
  "scheduling idle_add for onNotificationAdded" (fires synchronously,
  inside the original signal chain) and "idle_add callback running,
  calling onNotificationAdded" (fires on the next main-loop iteration,
  fresh call stack) debug logs around this.
- `lib/notch.js`'s `onNotificationAdded()` is back to a plain
  synchronous method (previous round's internal idle_add wrapping
  reverted — it was deferring the wrong thing).

What to check:
1. Reload the extension (disable/enable).
2. `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG'` (or
   capture afterward).
3. With the mouse away from the pill, run
   `notify-send "Caller-side defer test" "body"` once.
4. **Does the pill now visibly expand into the notification card**
   within a second or two?
5. If yes, send a quick burst of 2-3 `notify-send` calls — one at a
   time (~6s each) in order?
6. Transcribe the `dynamic-notch DEBUG: ...` lines into Notes. Expect
   to finally see "scheduling idle_add..." immediately after the
   existing chain, THEN "idle_add callback running..." (possibly with
   other mainloop activity logged in between, that's fine), THEN
   `Notch.onNotificationAdded`'s own entry log and everything after it
   (`queue pushed`, `_showNextNotification`, `setState`, `_menu.open()`)
   finally completing all the way through.
7. `journalctl --user -b | grep -i dynamic-notch` otherwise clean.

If the pill now shows notifications correctly (single + burst), mark
Verdict **PASS**. This would close out the whole notch-pill fix
(auto-open + notification mirroring) — the only thing left after that
would be a cleanup commit removing all the temporary debug logging. If
it still doesn't show, FAIL with whatever new log line (or lack of one)
appears.
