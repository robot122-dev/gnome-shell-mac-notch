Commit: 6abbe00031c45a110e68b3cd5e67341ea8b4e045
Verdict: FAIL

**Huge update after the human-initiated GNOME Shell restart (`killall -3
gnome-shell` on X11, performed by the human partner): the long-session
GLib main-loop degradation is completely resolved, and the full
notification-handling chain now executes end-to-end, every single
time, confirmed via exhaustive logging — but the pill still never
visibly shows a card.**

### What now works (confirmed, not a continuation of the halting saga)

The periodic `dnDebug dump` fires reliably every ~2s as designed. For
every notification sent after the restart, the array shows the
**complete** chain, all the way through:
```
scheduling idle_add, title=... 
idle_add callback running, title=...
onNotificationAdded ENTRY title=... state=idle
queue pushed, newLen=1
calling _showNextNotification()
_showNextNotification ENTRY queueLen=1
_buildNotificationCard returned ok
setState ENTRY state=notification, hasContent=true, menuIsOpenBefore=false
setState calling this._menu.open()
after this._menu.open(), isOpen=true
after setState('notification'), menu.isOpen=true, state=notification
_showNextNotification() returned
```
...and then correctly, 6 seconds later:
```
_showNextNotification ENTRY queueLen=0
setState ENTRY state=idle, hasContent=false, menuIsOpenBefore=true
```
Reproduced identically for 6 separate single notifications ("Post-restart
retest", "Screenshot timing test", "Tight timing", "Precise shot", "Zoom
check", plus one that arrived on its own from a "Claude" source right at
enable() time) — every one reaches `isOpen=true` and auto-closes
correctly after 6s. **Burst queueing also works correctly**: sent
"Burst1"/"Burst2"/"Burst3" ~0.3s apart — Burst1 opened immediately
(state was idle), Burst2 and Burst3 correctly queued behind it
(`state=notification` when they arrived, `newLen=2`, `newLen=3`,
neither called `_showNextNotification()` again since the gate correctly
saw non-idle state).

**This conclusively confirms the whole multi-round investigation's
premise was right**: the long test session (many dozens of
disable/enable cycles over several hours) had genuinely degraded this
GNOME Shell instance's GLib main-loop/module state, not a logic defect
in the fix commits themselves. The restart fixed it completely.

### What still doesn't work: the pill never visibly expands

Despite `isOpen=true` being reached and held for the full 6s every
time, **the pill stays in its small idle shape on screen** — confirmed
with multiple screenshots timed as tightly as possible to the
`notify-send` call (including a single combined `notify-send; import`
command with no intervening delay, and a check while "Tight timing" was
*provably still open* per the dump, several seconds into its 6s
window). Also checked a brightened/contrast-boosted crop of the full
area around and below the pill in case something was rendering too
dark against the desktop background — nothing visible anywhere.

**Possible lead**: `stylesheet.css` defines `.dynamic-notch-pill.expanded`
(line ~10) with presumably different sizing, but `grep -n "expanded" lib/notch.js`
finds **no occurrence at all** — nothing in the JS ever adds or removes
an `expanded` style class on the pill actor. If the pill's own visual
resize is meant to be driven by toggling this CSS class (separate from
the `PopupMenu`'s own `open()`/`isOpen`), and nothing ever does that,
that would fully explain this symptom: the popup menu object genuinely
opens (`isOpen=true`, matching PopupMenu's own internal state) but
whatever makes it *visible* — sizing/placement/parenting on the pill
itself — never engages. I haven't verified this is the actual cause,
only that it's a concrete, checkable candidate; I did not change any
code, only read it.

Notes:
- `journalctl --user -b | grep -i dynamic-notch` otherwise clean (no
  unrelated JS ERROR/WARNING) across this entire round.
- Environment: X11, confirmed post-restart (`gnome-shell` PID 906591,
  started 21:31, fresh from the human partner's restart). No synthetic
  input used.
- Git note: this round's request (`afa6536`) was committed on a stale
  base (before my prior `d6cdd41` result for this same commit), so
  `git pull --ff-only` conflicted. Per the human partner's explicit
  instruction, I reset local `master` to match the cloud agent's branch
  (`git reset --hard origin/claude/bold-albattani-nwwlpr`, then pushed),
  which is why the previous `6abbe00.md` (the pre-restart FAIL) is
  replaced by this one rather than coexisting — the human partner chose
  this resolution, I didn't decide it unilaterally.
