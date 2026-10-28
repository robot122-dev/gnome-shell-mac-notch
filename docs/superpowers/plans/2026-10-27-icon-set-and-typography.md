# Island Icon Set and Typography Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw every glyph the island shows with the human partner's own icon set (from their Figma mockup) and set the island's text in the mockup's typography, while all state and clicks still come from the real GNOME indicators.

**Architecture:** Ship outlined `*-symbolic.svg` icons in `icons/`; icons are loaded as Gio.FileIcon on `icons/dn-<name>-symbolic.svg`; nothing is registered. St recolours them from CSS `color` like system symbolic icons. A pure lookup module `lib/icons.js` maps real GNOME icon names to ours; proxies that mirror a real icon use one helper that substitutes our icon when mapped and otherwise passes the real icon through. Typography is CSS only.

**Tech Stack:** GJS ESM, St/Clutter (Shell 46.0), SVG, CSS; gjs unit tests for the pure module.

**Spec:** `docs/superpowers/specs/2026-10-27-icon-typography-design.md` (read it first; the mockup https://cold-sphere-54825312.figma.site/ is the authority for glyph geometry and type values — open it in a browser and read its inline `<svg>` paths and computed styles).

## Global Constraints

- Work on `master` directly; no worktree/branch/PR.
- Test ONLY in a nested shell (`dbus-run-session -- gnome-shell --nested --wayland --unsafe-mode`, `GSETTINGS_BACKEND=memory` or an isolated keyfile). Never run gsettings/dconf/gdbus/xdotool/pkill against the real session; kill the nested shell by exact PID. Never restart or touch the real gnome-shell.
- Never reparent a real GNOME widget; never reimplement system state logic; proxy-and-bind only; every connection on a real object tied to the proxy via `connectObject`.
- `enable()`/`disable()` fully reversible, zero leaked connections. (Task 1 found GNOME 46 exposes no icon-theme search path to extensions; our icons are loaded as `Gio.FileIcon` on `icons/dn-<name>-symbolic.svg`, which St recolours like themed symbolic icons — nothing is registered, nothing to undo.)
- Icon style (from the mockup): 24x24 grid, line style, stroke 1.65, round caps and joins, no fills, rounded-rect geometry. File naming: `icons/dn-<name>-symbolic.svg`.
- Typography (from the mockup, Inter family): font stack `Inter, "Ubuntu Sans", Cantarell, sans-serif`; clock 13px/600, tracking +0.13px; workspace counter 9px/700; language badge 8px/700, tracking +0.32px; media title 11px/700; media artist 9px/400; tile label 8px/600; uppercase micro-labels 8-9px/700, tracking +0.3..+0.7px; large titles 600 with negative tracking. Inter is NOT installed on the host (Ubuntu Sans is); do not ship or install fonts.
- Tile titles/subtitles stay bound to the real items (localized); only their typography changes.
- Third-party tray icons and notification icons are not redrawn.

## Review Focus

- A real icon name we have no icon for (or a gicon that is not themed, e.g. an app icon) must still render the real icon — never blank. Test: `mapIcon('unknown-symbolic') === null`; live: pass-through shown.
- State changes after build (mute, airplane mode, Wi-Fi level, battery level) must swap the glyph live, in both directions, with no rebuild.
- Light theme: our icons must stay legible (recoloured by `color`, `dynamic-notch-light` ink), including "on" accent tiles; dark too.
- No leaked handlers on real items after 3x disable/enable and N rebuilds of the Quick Settings section (existing rebuild-on-visibility mechanism); St's texture cache keys icons by path, so an edited SVG shows only after a shell restart (development note, not a defect).
- Outlined icons must stay crisp at the sizes used (14-21px): check 14px, 16px, 18px in screenshots.

---

### Task 1: Outlined icon set and Shell registration

**Files:**
- Create: `icons/dn-*-symbolic.svg` (one per icon), `icons/INVENTORY.md`
- Create: `tools/make-icons.*` (the one-off conversion tool, whatever language/tooling works on this host; `rsvg-convert` exists, Inkscape and `svgpathtools` do not) and `tools/icons-src/*.svg` (the stroke sources)
- Modify: `extension.js` (register/unregister the search path), `.gitignore` only if needed

**Interfaces:**
- Consumes: the mockup's inline SVG paths (24x24, stroke 1.65, round).
- Produces: `icons/dn-<name>-symbolic.svg` files; `icons/INVENTORY.md` — a table `real GNOME icon name | our icon name (without dn- prefix and -symbolic suffix) | note` covering every icon the live idle row and Quick Settings tiles emit on GNOME 46, including state variants; `registerIconPath()`/`unregisterIconPath()` helpers (location is the builder's call; extension.js calls them from enable()/disable()).

- [ ] **Step 1: Inventory.** In the nested shell, via `org.gnome.Shell.Eval`, dump every `icon-name`/`gicon` name the idle-row glyphs (`quickSettings._indicators` children) and each Quick Settings grid item / footer button currently expose, and cycle the states reachable on this machine (volume mute/levels, brightness, night light, dark style, airplane/rfkill if present, power profile, wired network connected/disconnected, VPN). Record into `icons/INVENTORY.md`. Hardware this machine lacks (Wi-Fi, Bluetooth, battery): take the names from the extracted GNOME 46 sources (`gresource extract /usr/lib/gnome-shell/libshell-14.so /org/gnome/shell/ui/status/network.js`, `bluetooth.js`, `power.js`, `volume.js`, `ui/quickSettings.js`) so laptops are covered too.
- [ ] **Step 2: Does St recolour strokes?** Test live with one stroke-only symbolic SVG and one outlined (fill-only) copy loaded as a themed `*-symbolic` icon via `icon_name` with `-st-icon-style: symbolic` and a CSS `color`; screenshot both in dark and light. Record the result. If strokes recolour fine, skip outlining and ship the stroke sources directly (simpler); otherwise outline.
- [ ] **Step 3: Draw the set.** Icons present in the mockup (wifi, volume, battery, bluetooth, moon, sun, power, record/camera, lock, settings/gear, vpn/shield-check, bell, chat, cloud, prev, pause, next) use the mockup geometry as drawn. Missing states from the inventory (play, wifi 1/2/3 arcs, wifi-off, wired network, volume low/muted, battery levels/charging, bluetooth-off, airplane, network-offline, tray fallback, media-art placeholder, …) are designed in the same language (24x24, stroke 1.65, round, rounded-rect geometry). Produce the `icons/*.svg` via `tools/`, and commit both sources and tool so the set is reproducible.
- [ ] **Step 4: Register on enable, remove on disable.** Use `St.IconTheme`'s `append_search_path` (present in 46; find the Shell's shared theme instance via St/TextureCache, e.g. `St.TextureCache.get_default()`; verify live) pointing at `<extension dir>/icons`. Find or implement removal on disable (`get_search_path`/`set_search_path` or a documented alternative) so the Shell's icon theme returns to its original state; register once per enable.
- [ ] **Step 5: Live check.** In the nested shell, render each shipped icon once at 14/16/18px, dark and light; screenshot a contact sheet; confirm recolouring and crispness. 3x disable/enable: search path count unchanged after each cycle.
- [ ] **Step 6: Run the unit suite and commit** (`feat: island icon set from the mockup, registered with the Shell icon theme`).

---

### Task 2: Mapping module and proxy wiring

**Files:**
- Create: `lib/icons.js`, `tests/icons.test.js`
- Modify: `lib/panelIndicatorProxy.js` (status glyphs, tray fallback), `lib/quickSettingsProxy.js` (tiles, slider icon, footer buttons), `lib/notch.js` (media controls, art placeholder, notification card unchanged), `stylesheet.css` (`-st-icon-style: symbolic` on island icon classes)

**Interfaces:**
- Consumes: `icons/INVENTORY.md` from Task 1 (real name -> our name).
- Produces:
  - `export function mapIcon(name: string|null|undefined): string|null` — our icon name as used in INVENTORY.md (without the `dn-` prefix and `-symbolic` suffix, e.g. `'wifi'`) or `null` when unmapped; handles the wildcard families INVENTORY.md states (e.g. signal levels, volume levels, battery levels). Pure; table-driven from INVENTORY.md.
  - `export function ourGicon(name: string): Gio.FileIcon` — `new Gio.FileIcon({file})` for `<extension dir>/icons/dn-<name>-symbolic.svg`; resolve the directory from `import.meta.url` (`GLib.Uri.resolve_relative(import.meta.url, '../icons/', GLib.UriFlags.NONE)` from `lib/`). Cache one FileIcon per name.
  - `export function iconNameOf(iconName: string|null|undefined, gicon: Gio.Icon|null|undefined): string|null` — the real icon's name: `iconName` if set, else `gicon.names[0]` when `gicon` is a `Gio.ThemedIcon`, else `null` (FileIcon/EmojiIcon/app icons -> `null`).
  - `export function bindMappedIcon(source: GObject.Object, proxyIcon: St.Icon): void` — keeps `proxyIcon` in sync with `source`'s `icon-name`/`gicon`: when `mapIcon(iconNameOf(...))` hits, set `proxyIcon.gicon = ourGicon(name)` (not `icon_name`) and clear `icon_name`; otherwise mirror the real `gicon`/`icon-name` unchanged. Initial sync immediately; live updates via `source.connectObject('notify::icon-name', ..., 'notify::gicon', ..., proxyIcon)` (lifetime-tied, no bare connect).

- [ ] **Step 1: Write the failing tests** in `tests/icons.test.js` (run with `gjs -m`): `mapIcon` returns our name for every row of the table (generate the cases from the table), `mapIcon('totally-unknown-symbolic') === null`, `mapIcon(null) === null`, `iconNameOf('foo', null) === 'foo'`, `iconNameOf(null, new Gio.ThemedIcon({name: 'bar'})) === 'bar'`, `iconNameOf(null, new Gio.FileIcon({file: ...})) === null`, `iconNameOf(null, null) === null`.
- [ ] **Step 2: Run to verify failure** — `gjs -m tests/icons.test.js` fails (module missing).
- [ ] **Step 3: Implement `lib/icons.js`** with the table from `icons/INVENTORY.md`. Keep it pure (no St/Shell imports) so it loads under plain gjs.
- [ ] **Step 4: Run to verify the tests pass.**
- [ ] **Step 5: Implement `bindMappedIcon`** (in `lib/icons.js` if it can stay free of St imports at module load via the existing deferred-import style; otherwise next to the proxies — follow `quickSettingsProxy.js`'s existing pattern) and replace the `bind_property('gicon'|'icon-name', ...)` pairs in `buildCoreStatusGlyphs`, `buildTrayIndicatorProxy`, `buildToggleProxy`, `buildSliderProxy`, `buildMenuToggleProxy` and the footer proxies with it. Switch our own hardcoded names (`lib/notch.js` media controls and art placeholder, tray fallback `application-x-executable-symbolic`) directly to our names.
- [ ] **Step 6: Live-verify** (nested shell, dark and light, screenshots): idle row glyphs, expanded popup tiles/slider/footer/media card all show our icons; toggle mute and Night Light/Dark Style via the real items and watch the glyph swap; confirm an unmapped real icon (e.g. a third-party tray icon, the Settings app gicon if it stays a gicon) still renders the real one; 3x disable/enable and N rebuilds: handler counts on real items return to baseline.
- [ ] **Step 7: Run the unit suite and commit** (`feat: map real GNOME icons to the island icon set`).

---

### Task 3: Typography from the mockup

**Files:**
- Modify: `stylesheet.css`, and any inline `set_style` strings in `lib/*.js` that set fonts (grep first)
- Modify: `README.md` (short "Appearance" note: icon set, font stack, Inter optional)

**Interfaces:** none.

- [ ] **Step 1: Apply the type values** from Global Constraints to the island root and the specific classes (clock, workspace counter if present, language/keyboard badge, media title/artist/time, tile label/subtitle, footer, notification title/body). Use the font stack on the island root so every descendant inherits.
- [ ] **Step 2: Verify what St actually honours.** In the nested shell, check `font-family`, `font-size`, `font-weight`, `letter-spacing`, and `text-transform`; drop any property St ignores (note which in a one-line CSS comment) rather than leaving dead rules. Check the Ubuntu Sans fallback is what renders here.
- [ ] **Step 3: Screenshots** (dark and light) of the idle row and the expanded popup; confirm no clipped text (the 8px labels with letter-spacing) and unchanged layout widths for long localized strings (Russian titles).
- [ ] **Step 4: Update README, run the unit suite, commit** (`style: island typography from the mockup`).

---

### Task 4: Component geometry from the mockup (media card, slider, tiles, footer)

Added mid-execution (ledger ruling): after Tasks 1-2 the icons are ours but several components still don't look like the mockup — media transport icons are huge (48px) with no round primary button, the volume slider renders as a white bar over a grey block (the QS slider reuses the media progress-bar classes; the 4px fill sits at the top of a vertically stretched track), tiles/hero lack the mockup's icon chip and state dot. Values below were read from the mockup's live DOM (computed styles) — use them verbatim; dark values shown, light-mode variants follow the existing `dynamic-notch-light` descendant-rule mechanism (same alpha magnitudes, ink `rgb(41,40,37)` instead of white, as already done for the other surfaces).

**Files:**
- Modify: `stylesheet.css`, `lib/notch.js` (media card structure), `lib/quickSettingsProxy.js` (slider, hero icon chip, tile state dot, footer buttons, optional "N new" summary), `lib/island.js` only if `applyTheme()` needs to expose the accent for the new accent-coloured parts
- Test: screenshots; unit tests only for any new pure helper

**Interfaces:** Consumes the accent already pushed by `Island.applyTheme()` → `setQsAccentRgb()`; produces no new exports required.

Mockup values (dark):
- Media card (`.player`): padding 10, gap 11, radius 16 (already done in Task 3 of the previous plan). Album art: 41x41, radius 11, background `linear-gradient(145deg, rgb(67,86,110), rgb(32,40,53) 60%, rgb(23,32,45))` (St supports only a two-stop linear gradient via `background-gradient-start/end/direction` — use start `rgb(67,86,110)` to end `rgb(23,32,45)`, vertical/horizontal as closest; note the limit), shadow `inset 0 1px 0 rgba(255,255,255,.15), 0 5px 12px rgba(0,0,0,.2)`; inside it a 30px circle `rgba(104,172,246,0.42)` holding our music/art glyph. Title 11px/700, artist 9px; progress track height 3, radius 9, `rgba(255,255,255,0.14)`, fill `rgb(217,219,222)`.
- Transport: three 26x26 round buttons, gap 1, glyphs 16px, ink `rgb(248,248,248)`; the primary (play/pause) button is a filled circle `rgb(237,243,250)` with ink `rgb(11,15,20)` (hover `#fff`).
- Volume row: height ~45, radius 14, padding 0 13, gap 9, background `rgba(255,255,255,0.043)`; speaker glyph 18px; slider track height 5, radius 10, filled part = accent, unfilled `rgba(255,255,255,0.15)`; thumb 13px circle, 2px accent border, fill `rgb(243,247,251)`, soft shadow; value label (e.g. "72") 9px, `rgb(149,153,157)`, right side.
- Hero tile (`.wifi-hero`): height ~66, radius 16, padding 11, gap 10, accent tint 17% / border 23% (already); icon chip 35x35 radius 11, solid accent background, white glyph, shadow `0 5px 12px rgba(accent,.2)`; chevron `›` at the right edge for menu-backed tiles.
- Neutral menu tile (`.bluetooth-card`): radius 15, padding 10, gap 8, ink `rgb(184,187,192)`.
- Toggle tiles: radius 15, padding 10, height 64-66; "on" state dot top-right 5px circle `rgb(117,179,250)` (use a lighter tint of the accent) with 3px halo `rgba(accent,.13)`.
- Footer (`.utilities`): 28px round buttons, background `rgba(255,255,255,0.055)`, ink `rgb(165,168,172)`, gap 7, padding-top 9; left side shows the notification summary (bell glyph + "N new", 9px, ink `rgb(127,132,138)`) — only if it can be driven from the real notification count without reimplementing anything (e.g. `Main.messageTray` sources' notification count via the already-connected mirror); if not cheaply possible, skip it and say so.

- [ ] **Step 1: Media card.** Rebuild `_buildMediaCard`/`_buildMediaControls` in `lib/notch.js` to the mockup geometry (album chip, 26px round transport buttons with 16px glyphs, filled round primary button, 3px progress). Keep the media-art placeholder logic and the Notification card unchanged. Screenshot dark and light with a fake MPRIS player in the nested session (as earlier tasks did).
- [ ] **Step 2: Slider.** Replace the QS slider's reuse of the media progress classes with its own structure: track (height 5, radius 10), accent fill, 13px thumb, optional value label. Keep the existing behaviour (drag writes `realItem.slider.value`, fill follows `notify::value` — leak-tied as now). Must not change the media progress bar. Screenshot: value 0, ~70, 100.
- [ ] **Step 3: Tiles.** Hero icon chip, menu-tile chevron, toggle state dot, footer buttons per the values above; light-mode via the `dynamic-notch-light` rules.
- [ ] **Step 4: Footer summary** (conditional, see above).
- [ ] **Step 5: Verify** (nested shell, dark and light, screenshots of idle row + expanded popup + media), run the unit suite, commit (`style: component geometry from the mockup`). 3x disable/enable: handler counts unchanged.

---

### Task 5: Mockup parity pass 2 (human partner: "make it super, decide as you see fit")

Added after the final review, by the human partner's delegation of the two open product questions: remove the media time line (the mockup has none) and present the secondary menu toggles (power profile, VPN, …) the way the mockup does. Remaining differences are closed where St can express them.

**Files:** `lib/notch.js` (media card), `lib/quickSettingsProxy.js` (`buildQuickSettingsSection`, `buildMenuToggleProxy` + a compact variant), `stylesheet.css`; tests only for any new pure helper.

**Interfaces:** consumes `pickLayout`, `buildMenuToggleProxy`, the existing accent/light-mode plumbing; produces no new exports required.

- [ ] **Step 1: Media card.** Remove the "1:50 / 4:00" time line (keep `formatTime` if still used elsewhere/tested). Make the 3px progress track fill the info column up to the transport buttons (mockup) instead of a fixed 180px; fill = fraction of the track's allocated width (same allocation-resync approach as the QS slider, no leaked `later`/signal sources; media cards are rebuilt per track update, so destroy-safety matters).
- [ ] **Step 2: Compact secondary menu tiles.** The mockup shows the power-profile control as a compact toggle-sized tile in the toggle row ("Balanced": power glyph on top, the current value as the label, the on-dot top-right). Keep the hero + first menu tile pairing from the previous pass; render every OTHER menu-backed toggle (power profile, extra VPNs, …) as a compact tile in the toggle row: icon, the real item's `subtitle` (current value, e.g. "Производительный"/"Balanced") as the label falling back to `title` when there is no subtitle, on-dot bound to `checked`, still opening the real flyout in front of the popup (reuse `_bindRealFlyout`; no new connections on real objects without lifetime tying). Long Russian values must not clip or blow out the row (ellipsize / min-width).
- [ ] **Step 3: Side-by-side parity audit.** Open the mockup (https://cold-sphere-54825312.figma.site/) and compare the nested-shell screenshot of the expanded popup (dark and light) region by region: spacing between rows (mockup gaps 8px), card paddings, panel padding 15, radii, row heights (toggle tiles 64-66, volume row 45, hero 66), media card height (~64), footer. Fix every remaining difference St can express; list the ones it cannot with the reason. Include the idle pill (clock, glyph spacing, badge) against the mockup's idle pill (43px tall, padding 0 17px, fully round).
- [ ] **Step 4: Verify and commit.** Real screenshots dark + light (idle row, expanded popup with media, popup without media, long Russian strings), flyouts still open in front/next to the right tile, handler counts unchanged after 3 rebuilds and 3x disable/enable, unit suite; commit (`style: mockup parity pass 2 — media card, compact menu tiles, spacing`).
- **HARD RULE for this task (a previous implementer violated it): do not create ANY synthetic input — no Clutter virtual devices (`create_virtual_device`), no xdotool, no XTest — in the nested shell; on this X11 host the nested shell shares the real display and such input hits the user's real windows. Exercise handlers via Eval (call the handler / emit the signal on our proxy), and check hit areas with `pick()`.**
