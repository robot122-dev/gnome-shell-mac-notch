# Island icon set and typography — design

Date: 2026-10-27. Source of truth for the look: the human partner's own Figma
mockup, https://cold-sphere-54825312.figma.site/ ("Floating Island",
exploration 02). Everything below was read from that page's live DOM, not
estimated. This is an addendum to
`2026-10-26-dynamic-notch-panel-replacement-design.md`; its anti-goals still
bind.

## Intent

The human partner does not want GNOME's standard icons or the system font look.
They want the island to carry its own, original visual identity — the one they
drew. Today every glyph is a one-way mirror of whatever icon the real GNOME
indicator carries (Adwaita/Yaru symbolic icons), and text takes the Shell
default font. The ask: same behaviour (state still comes from the real
indicators; clicks still forward to them), but drawn with their icon set and
their typography.

"Functions as before, not a mirror of the picture": the data flow stays
proxy-and-bind; only the glyph that represents a state changes.

## Goals

- One cohesive icon set, taken from the mockup: 24x24 grid, line style,
  stroke 1.65, round caps and joins, no fills, rounded-rect geometry.
- Every glyph the island draws for a mirrored state uses that set when we have
  a matching icon; otherwise it falls back to the real GNOME icon (never a
  blank, never a crash).
- Icons recolour with the theme (light/dark, ink, accent "on" state) exactly
  like system symbolic icons — no per-theme asset sets.
- Typography from the mockup: Inter 400-800, tight tracking on large titles,
  uppercase tracked micro-labels, tabular-looking clock; falls back to the
  system font where Inter is not installed.

## Non-goals

- Replacing the words on tiles. Tile titles/subtitles stay bound to the real
  items (localized, always in sync). Typography changes, wording does not.
  (The mockup's English labels "Dark Style / Night Light / Balanced / Record"
  are placeholders for the real items' own titles.)
- Third-party tray icons and notification icons (they come from other apps;
  not ours to redraw).
- Shipping or installing the Inter font. An extension cannot register a font
  without installing it into the user's system; Inter is not installed on this
  machine (Ubuntu Sans is). CSS lists `Inter, Ubuntu Sans, Cantarell, sans-serif`.
- Backdrop blur (St has no support; unchanged from the visual-parity plan).
- A user-facing icon-pack setting. One set, ours.

## Anti-goals (a failure even if it "works")

- Reimplementing or second-guessing system state. The mapping is
  "real icon name -> our icon", nothing else; no logic about Wi-Fi/battery
  state beyond reading what the real indicator already says.
- Reparenting real widgets, leaking connections, or breaking disable()/enable()
  reversibility.
- An icon that silently disappears: an unmapped real icon must still render
  (the real one).

## Constraints

- GNOME Shell 46.0, GJS ESM; St recolours *symbolic* icons from CSS `color`
  only for icons resolved as themed `*-symbolic` names (or equivalent St
  symbolic loading). Stroke-only SVG is not recoloured by St — strokes must be
  converted to filled outlines for the recolour to work.
- Nested-shell testing only; no restart of the real shell without the human
  partner's explicit go-ahead.
- Tools on this host: `rsvg-convert` exists; Inkscape and `svgpathtools` do not.
  The builder picks how to convert strokes to outlines (e.g. a small one-off
  script committed under `tools/`, or hand-built geometry) and documents it.

## Approaches considered

1. **Symbolic SVG files, stroke->outline, auto-recolour (chosen).** Ship
   `icons/*-symbolic.svg` (outlined), register the directory with the Shell's
   icon theme search path, reference by themed name. A single lookup table maps
   real GNOME icon names to ours. Theme tracking is free; least code.
   Trade-off: the stroke->outline conversion is a one-time step and is not
   pixel-identical to a live 1.65 stroke.
2. Stroke SVGs as drawn, one light and one dark copy, swapped on theme change.
   Pixel-exact, but doubles assets, needs swap logic, and accent states need
   more variants.
3. Draw with Cairo in code from the path data. Any colour/size, no files, but
   the most code and an SVG-arc parser to write; brittle.

Human partner picked 1 ("первый").

## Design

### Assets
`icons/` directory in the extension, one `dn-<name>-symbolic.svg` per icon,
24x24 viewBox, outlined. Source geometry = the mockup's inline SVG paths
(authoritative; the builder re-extracts them with a devtools snippet).

Icons present in the mockup (use as drawn): wifi, volume, battery, bluetooth,
moon (dark style), sun (night light), power, record (camera), lock, settings
(gear), vpn (shield+check), bell, chat, cloud, prev / pause / next, overview
grid (not used by the island), plus the "›" chevron glyph.

Icons the mockup does not draw but the real indicators need — to be designed in
the same language (24x24, 1.65 stroke, round, rounded-rect geometry), only for
states the live indicators actually produce on GNOME 46:
play (media), wifi at 1/2/3 arcs and wifi-off/disconnected, wired network,
volume low / muted, battery levels and charging, bluetooth-off,
airplane/rfkill, network-offline, tray fallback, media-art placeholder.
Final list = whatever the builder finds in the real icon-name inventory (see
below), not a guess.

### Mapping layer
New module `lib/icons.js`: a plain table `real icon name -> our icon name`
plus `mapIcon(realName)` returning our name or `null`. Pure, unit-tested in the
gjs harness. Proxies that currently do
`realIcon.bind_property('icon-name'|'gicon', proxy, ..., SYNC_CREATE)` switch to
`bind_property_full` with a transform that: reads the real icon name (from
`icon-name`, or `gicon.names[0]` for a ThemedIcon), returns our themed icon if
`mapIcon` hits, else passes the real value through unchanged. Binding stays
one-way and lifetime-tied; no new connections on real objects.

Inventory step (builder): dump every icon name the live idle row and Quick
Settings tiles emit on GNOME 46 (nested shell, `org.gnome.Shell.Eval`),
including state variants, and build the table from that.

Our own hardcoded icons (`lib/notch.js` media controls and art placeholder,
tray fallback in `lib/panelIndicatorProxy.js`, footer buttons) switch directly
to our names.

### Typography
`stylesheet.css`: set `font-family: Inter, "Ubuntu Sans", Cantarell, sans-serif`
on the island root; clock 13px/600 with +0.13px tracking; large titles 600 with
negative tracking; micro-labels 8-9px, 700, uppercase, +0.3 to +0.7px tracking;
weights per the mockup's computed values (workspace counter 9px/700, language
badge 8px/700, media title 11px/700, tile labels 8px/600).
St supports `font-family`, `font-size`, `font-weight`, `letter-spacing`
partially — the builder verifies each property actually applies in the nested
shell and drops what St ignores, noting it.

### Verification
Screenshots in the nested shell, dark and light, of: idle row, expanded popup
(tiles, slider, footer, media card). Plus: a live state change (e.g. mute,
airplane mode toggle via the real item inside the nested session) swaps the
glyph through the mapping; an unmapped name still renders the real icon; 3x
disable/enable leaves no leaked connections and the icon search path is
removed again on disable.

## Left to the builder

- How to produce the outlined SVGs (script vs hand-built), and where the
  one-off tooling lives.
- The exact way to register `icons/` with the Shell's icon theme in 46 and to
  remove it on disable() (decide by reading the real `st` API / live test).
- Exact glyph designs for the missing states, within the stated style.
- Which St font properties actually take effect.

## Calls I made (not the human partner's)

- Tile wording stays from GNOME (non-goal above) — my recommendation, accepted
  implicitly with "первый"; flag if wrong.
- Font fallback chain and not shipping Inter.
- Skipping the overview-grid icon (the island has no Activities button).
