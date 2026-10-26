Commit: 6964253c0d8ff78cb33302b6a609dbddbd3c8954
Scenario: notification
What changed: Diagnostic-only, but a different kind of diagnostic this
time. Four straight rounds (aa75416, 6a8dd34, 34e47dc, 0089087) all
showed the exact same cutoff point inside `onNotificationAdded()` — not
moving even one statement regardless of how the code there was
restructured. That the cutoff point itself never moved despite real
code changes is suspicious: it raises the possibility that the issue
isn't in the traced statements' logic at all, but in whether
`console.log()`'s output is actually reaching journald from this
specific nested call stack (GObject 'notification-added' signal →
mirror's manual listener loop → this method) — as opposed to execution
genuinely halting there.

Added `debugFileLog(msg)` — writes synchronously to
`$TMPDIR/dynamic-notch-debug.log` (NOT via console.log/journald at
all, via `GLib.file_get_contents`/`file_set_contents` directly) at the
same points in `onNotificationAdded()` that already have a
`console.log`. This is a second, independent channel: if it shows MORE
lines than the journal does for the exact same test run, that proves
logging itself is the artifact; if it cuts off at the exact same point,
that proves execution really does stop there.

What to check:
1. Reload the extension (disable/enable).
2. Before testing, note/clear the file if you want a clean run:
   `cat /tmp/dynamic-notch-debug.log 2>/dev/null` (or your actual
   $TMPDIR if different — print `echo $TMPDIR` to confirm the path
   first since it may not be `/tmp`).
3. With the mouse away from the pill, run
   `notify-send "File channel test" "body"` once.
4. Paste the FULL contents of that debug file into Notes, in full —
   every line, however many there are.
5. Also paste the `journalctl --user -b | grep -i 'dynamic-notch DEBUG'`
   output from the exact same test run, for direct side-by-side
   comparison.
6. Say explicitly in Notes: did the file have MORE lines than the
   journal, the SAME number (cutting off at the same point), or
   something else entirely (e.g. the file wasn't created at all, which
   would itself be a different finding — a permissions/path issue
   worth naming).

Mark Verdict FAIL again (still diagnostic) and put both full captures
in Notes side by side.
