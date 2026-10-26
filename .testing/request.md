Commit: 6abbe00031c45a110e68b3cd5e67341ea8b4e045
Scenario: notification
Status: **waiting on a human-initiated GNOME Shell restart before
re-testing.** Your last result (a repeating `GLib.timeout_add_seconds`
set up unconditionally in `enable()`, outside any notification signal
context, never firing once in 20+ seconds) suggests this very long
testing session (many dozens of disable/enable cycles over several
hours) may have degraded GLib main-loop state in some way, not a
deterministic defect in the current code. The human partner has said
they'll restart the live Shell themselves when convenient (same kind of
action as the earlier stale-module-cache fix, which did resolve things
cleanly last time).

What changed since the last functional result: nothing code-wise beyond
diagnostics. The actual fix under test is still what's in this commit —
`notificationMirror.js`'s removed `policy.showBanners` gate (the real,
confirmed root cause of notifications not mirroring at all), plus
`notch.js`'s auto-open-on-content fix, plus the `GLib.idle_add`
caller-side deferral in `extension.js`. The periodic `dnDebug dump`
timeout and the `globalThis.__dnDebug` trace array are diagnostic-only
and harmless to leave running for this retest.

What to check, once the human partner has restarted the real GNOME
Shell session (do NOT perform the restart yourself — wait for them):
1. Reload the extension (disable/enable) on the fresh session.
2. `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG'`.
3. Confirm first: does the repeating `dnDebug dump (len=...)` line
   now appear every ~2 seconds on its own, with nothing else going on?
   (This alone would confirm the GLib main-loop state is healthy again
   post-restart, independent of the notification path.)
4. With the mouse away from the pill, run
   `notify-send "Post-restart retest" "body"` once.
5. Does the pill now visibly expand into the notification card?
6. Send a quick burst of 2-3 `notify-send` calls — one at a time (~6s
   each) in order?
7. Transcribe the relevant `dynamic-notch DEBUG` lines (including any
   `dnDebug dump` lines showing queue/state progress) into Notes.
8. `journalctl --user -b | grep -i dynamic-notch` otherwise clean.

If the pill now shows notifications correctly (single + burst), mark
Verdict **PASS** — this would close out the whole notch-pill fix. If it
still doesn't show post-restart, that would mean the issue is a genuine
code defect after all (not session degradation), and the dump/trace
output should finally pinpoint exactly where. If the human hasn't
restarted yet when you check this, there's nothing new to test — no
need to repeat the same capture against the same un-restarted session;
just note that and wait.
