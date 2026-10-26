Commit: b2428917093fd814f43d0ce0e0f6d79b8b2c42bd
Scenario: notification
What changed: Diagnostic-only, switching channels entirely. Your e42ac69
result showed that console.log/journald output itself can be
unreliable in this long-running session — two debug lines around the
`GLib.idle_add()` call never appeared even though the code they
wrapped demonstrably ran (confirmed by `onNotificationAdded`'s own
entry log firing afterward). The file-based channel from earlier rounds
may have had the same kind of problem. Replaced both with the simplest
possible channel: a plain JS array on `globalThis.__dnDebug`, appended
to with nothing but a string push — no I/O, no GObject calls, nothing
that can silently fail or get rate-limited by journald.

What to check — this round uses Looking Glass instead of journalctl:
1. Reload the extension (disable/enable).
2. Open Looking Glass: `Alt+F2`, type `lg`, Enter. Go to its "Evaluator"
   tab (or whichever tab runs JS).
3. Optionally clear the array first by evaluating:
   `globalThis.__dnDebug = []`
4. With the mouse away from the pill, run
   `notify-send "Global array test" "body"` once (from a terminal, not
   from inside Looking Glass).
5. Back in Looking Glass, evaluate:
   `globalThis.__dnDebug.join('\n')`
   and paste the FULL result into Notes, verbatim, however many lines
   it has (if it's empty or undefined, say so explicitly — that would
   itself be a very important finding: it would mean the array is being
   reset or the module-level `globalThis.__dnDebug` isn't shared the
   way expected).
6. Does the pill visibly expand into the notification card? (The actual
   thing being fixed — note this regardless of what the array shows.)
7. Still check `journalctl --user -b | grep -i dynamic-notch` for any
   unrelated JS ERROR/WARNING (the handful of console.log calls kept in
   extension.js's enable()/_syncNotifications() should still show —
   note if even those are now missing, which would be a further data
   point about logging reliability in general).

Mark Verdict FAIL again (still diagnostic) and put the full
`globalThis.__dnDebug` dump in Notes — this should finally show,
unambiguously, exactly how far the notification-handling chain gets.
