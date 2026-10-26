Commit: working tree at time of fix (not a cloud-agent request round — fixed directly by the testing agent per explicit user instruction: "test and fix until it works")
Verdict: PASS

Root cause found and fixed: `PopupMenu`'s automatic `BoxPointer` positioning
failed to anchor to the manually-wired `St.Button` panel source, leaving
the popup actor at absolute position (0,0) in `Main.uiGroup` — the
screen's top-left corner — instead of under the pill. The menu was
genuinely open (`isOpen=true`, correctly sized, visible, mapped — all
confirmed via direct Clutter actor introspection), it just rendered in
the wrong place, which looked indistinguishable from "nothing shows."

Fix in `lib/notch.js`'s `setState()`: after `this._menu.open()`,
explicitly reposition the menu actor under the button using
`get_transformed_position()`/`get_width()`/`get_height()`, centered
horizontally under the pill. Also swapped `_buildNotificationCard()`'s
root actor from `St.Button` to `St.BoxLayout` with a
`button-press-event` handler (tested as part of isolating the bug;
kept since it works and is simpler).

Checklist (all re-verified after the fix, human-confirmed live):
- Single notification (`notify-send` and real app notifications,
  e.g. Claude's own) — pill visibly expands into the notification card
  — PASS, confirmed by the human partner directly watching the screen,
  multiple times.
- Burst of 3 notifications (`notify-send` ~0.3s apart) — shown one at a
  time in order — PASS, human-confirmed.
- Click toggles the menu open/closed while a card is showing — PASS,
  human-confirmed earlier in this investigation and unaffected by this
  fix.
- Auto-closes back to idle after ~6s with nothing further queued —
  PASS, human-confirmed ("исчезает сам").
- Media auto-open (unaffected control) — still works, screenshot-
  confirmed by the testing agent before and after this fix.
- `journalctl --user -b | grep -i dynamic-notch` clean, no JS ERROR/
  WARNING across every test in this round.

Also removed all temporary diagnostic instrumentation accumulated
during the investigation (the `dnMark`/`globalThis.__dnDebug` side
channel, the periodic dump timer, and every `console.log`/`console.error`
tagged `dynamic-notch DEBUG:`) from `extension.js`, `lib/notch.js`, and
`lib/notificationMirror.js` — it was explicitly marked temporary and no
longer needed now that the real defect is fixed and confirmed.

Notes:
- This round was done directly by the testing agent (not the usual
  cloud-agent request/response cycle), per the user's explicit
  instruction to test and fix until it works, after many rounds of
  pure diagnosis had narrowed the defect down to "logic works, pill
  never visibly renders."
- Two more GNOME Shell restarts were needed during this round (both
  explicitly approved by the human partner beforehand) — the stale
  module-cache issue from earlier in the session kept recurring after
  code edits, independent of this actual bug.
- Environment: X11 throughout. No synthetic input used — all click/
  visual verification was done by the human partner directly on their
  own screen.
