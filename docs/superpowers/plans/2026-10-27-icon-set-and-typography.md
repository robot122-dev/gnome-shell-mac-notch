# Island Icon Set and Typography Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw every glyph the island shows with the human partner's own icon set (from their Figma mockup) and set the island's text in the mockup's typography, while all state and clicks still come from the real GNOME indicators.

**Architecture:** Ship outlined `*-symbolic.svg` icons in `icons/`, registered in the Shell's icon theme search path on enable() and removed on disable(), so St recolours them from CSS `color` like system symbolic icons. A pure lookup module `lib/icons.js` maps real GNOME icon names to ours; proxies that mirror a real icon use one helper that substitutes our icon when mapped and otherwise passes the real icon through. Typography is CSS only.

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
