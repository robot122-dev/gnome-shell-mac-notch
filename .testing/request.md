Commit: 6a8dd347d8b22fc86192e20a30631776f05a5301
Scenario: notification
What changed: Diagnostic-only again, localized one level deeper based on
your post-restart finding. The full chain now provably reaches
`Notch.onNotificationAdded()` with `state=idle`, and media's
`setState('media', ...)` auto-open still works as a control — so the
break is specifically inside `_showNextNotification()` →
`setState('notification', ...)` → `_buildNotificationCard()`. No real
Shell restart should be needed this time (the cache issue was fully
resolved by the one you already did). Added:
- Entry log for `_showNextNotification()` with the queue length.
- A try/catch around the `_buildNotificationCard()` call that
  force-logs any exception (message + stack) with our tag before
  re-throwing it — preserves current behavior, just makes a thrown
  error here impossible to miss even if it wasn't showing up as a
  normal JS ERROR before.
- Entry log for `setState()`: the requested state, whether content was
  passed, and `this._menu.isOpen` beforehand.
- Logs immediately before and after the `this._menu.open()` call itself
  (or the "already open, skipped" branch), so we can see exactly
  whether it's reached and what `isOpen` reads right after.

What to check:
1. Reload the extension (disable/enable — should work fine now, no
   restart needed per your confirmation that the stale-module issue is
   resolved).
2. `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG'` (or
   capture afterward via `journalctl --user -b`).
3. With the mouse away from the pill, run
   `notify-send "Post-fix trace" "body"` once.
4. Transcribe every `dynamic-notch DEBUG: ...` line that appears, in
   order, into Notes. This should show exactly one of:
   a) a thrown exception inside `_buildNotificationCard()` (the
      `_buildNotificationCard threw: ...` line, with message + stack),
   b) `setState('notification', ...)` logging but
      `this._menu.open()` never being reached or not actually flipping
      `isOpen` to true, or
   c) everything logging clean through "after this._menu.open(),
      isOpen=true" — in which case the bug would be purely visual/CSS
      (menu opens per its own state but renders with no visible size),
      which would be a different kind of fix than anything tried so far.

Mark Verdict FAIL again (still diagnostic) and put the full captured
sequence in Notes, however far it gets.
