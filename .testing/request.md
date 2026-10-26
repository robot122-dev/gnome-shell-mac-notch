Commit: 44cda27bce1756d9d42a1447a7b5bbdd68958f47
Scenario: notification
What changed: Diagnostic-only again, this time in `extension.js` instead
of `lib/notificationMirror.js`. Your last capture (on aa75416) showed
that NONE of the notificationMirror.js/notch.js debug logs fired, not
even `NotificationMirror`'s unconditional first constructor line — so
`new NotificationMirror(...)` itself is never being reached. Since
`_syncMedia()` runs synchronously right before `_syncNotifications()` in
`enable()` (same call, no await/async gap) and media auto-open is
already confirmed working live, the break has to be in `enable()`
itself, in `_syncNotifications()`'s read of the `notifications-enabled`
setting, or an exception that for some reason isn't showing up under a
"dynamic-notch" grep. Added:
- `console.log('dynamic-notch DEBUG: enable() start')` as the very
  first line of `enable()`.
- `console.log('dynamic-notch DEBUG: enable() end')` as the very last.
- A `try { this._syncMedia(); this._syncNotifications(); } catch (e) {
  console.error('dynamic-notch DEBUG: enable() threw ...') }` wrapper
  around both calls, so any exception gets force-logged with our own
  tag no matter how GNOME's own logging would have formatted it.
- `console.log` in `_syncNotifications()` printing the actual
  `notifications-enabled` value it read and whether a mirror already
  exists.
- `console.log` at the very top of `_createNotifications()`.

What to check:
1. Reload the extension (disable/enable) so this build is live.
2. `journalctl --user -f -o cat | grep -i 'dynamic-notch DEBUG'` (or
   capture afterward via `journalctl --user -b`).
3. With the mouse away from the pill, run
   `notify-send "Diag test 2" "body"` once.
4. Transcribe every `dynamic-notch DEBUG: ...` line that appears, in
   order, into Notes — including if `enable() start`/`enable() end`
   themselves don't appear (that would mean `enable()` isn't actually
   re-running on a disable/enable cycle at all, which would be a
   finding in itself). Do NOT restart the real GNOME Shell session to
   test this (Alt+F2 r or logout/login) — that's a live-session action
   and needs the human partner's own explicit go-ahead, not something to
   do as part of a debug step. If disable/enable turns out not to be
   reloading the code, say so in Notes and leave the restart decision to
   the human partner.
5. Also paste any `dynamic-notch DEBUG: enable() threw ...` line in
   full if it appears — that's the exception text + stack directly.

Mark Verdict FAIL again (still diagnostic, nothing fixed yet) and put
the full captured sequence + banner observation in Notes.
