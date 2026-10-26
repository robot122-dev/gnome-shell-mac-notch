Commit: 08fea6064b40bd4db5ec1e420d16bd3be8218e28
Scenario: notification
What changed: Removed the `source.policy.showBanners` gate that commit
ef0ba28 added to `lib/notificationMirror.js`'s `_onNotificationAdded()`.
Your last result (on d7e3348) confirmed by direct observation that
notify-send notifications stopped reaching the pill entirely, even
though the GNOME banner itself still appeared and every relevant
gsetting (`notifications-enabled`, `suppress-banners`,
`org.gnome.desktop.notifications show-banners`) was at its permissive
default — that gate was swallowing the notification before it ever
reached the pill's queue. This commit removes it; `NotificationMirror`
now re-emits every notification the tray hands it (same as before
ef0ba28), with `notifications-enabled`/`suppress-banners` as the only
gates, both already user-facing prefs.

Already-confirmed from prior rounds on this same pill fix and unaffected
by this change — no need to redo: media auto-open, idle collapse,
click-toggle (open/close + idle no-op), journalctl clean. This round
only needs the one previously-broken item:

What to check:
- With the mouse away from the pill, run `notify-send "Test" "body"` —
  does the pill now visibly expand into the notification card within a
  few seconds, same as the already-confirmed media card? (This is the
  exact scenario that failed last round.)
- Send a quick burst of 2-3 `notify-send` calls in a row — does the pill
  show them one at a time (~6s each) in order, rather than only the
  first/last one, or none at all?
- `journalctl --user -b | grep -i dynamic-notch` still clean across this.

If this passes, the whole notch-pill fix (auto-open + notification
mirroring) can be marked PASS overall.
