Commit: 6abbe00031c45a110e68b3cd5e67341ea8b4e045
Scenario: notification
What changed: Diagnostic-only. Looking Glass's Evaluator runs in a
separate JS realm from the extension's own module scope, so reading
`globalThis.__dnDebug` there (b242891) could never have shown anything
regardless of whether the array actually grew — that result is
inconclusive, not evidence either way. This round reads the array back
from *inside the extension's own realm* instead: a repeating 2-second
`GLib.timeout_add_seconds` in `enable()` dumps
`globalThis.__dnDebug`'s length and full contents via `console.log`,
the same kind of call that has reliably appeared in the journal every
single round so far (enable()'s own logging has never once gone
missing). Repeating it every 2 seconds gives the array's state many
chances to surface even if logging is only intermittently unreliable.

What to check:
1. Reload the extension (disable/enable).
2. `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG: dnDebug dump'`
   — you should see one line every ~2 seconds, something like
   `dnDebug dump (len=0): ` while idle.
3. With the mouse away from the pill, run
   `notify-send "Dump channel test" "body"` once.
4. Watch the next several dump lines (over the following ~10 seconds).
   **Does `len` ever become nonzero, and if so, what marks appear in
   the joined string?** (Expect to see things like "onNotificationAdded
   ENTRY ...", "queue pushed, newLen=1", "calling
   _showNextNotification()", "_showNextNotification ENTRY ...",
   "_buildNotificationCard returned ok", "setState ENTRY ...", "setState
   calling this._menu.open()", "after this._menu.open(), isOpen=..." —
   however far it actually gets.)
5. Does the pill visibly expand into the notification card? (The
   actual thing being fixed — note regardless of what the dump shows.)
6. Paste several consecutive dump lines (before and after the
   notify-send) into Notes, verbatim.
7. `journalctl --user -b | grep -i dynamic-notch` otherwise clean.

Mark Verdict FAIL again (still diagnostic) and put the dump lines in
Notes — this should finally give an unambiguous, reliably-observed
answer to how far the notification-handling chain actually gets.
