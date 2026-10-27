# Icon inventory: real GNOME 46 icon -> island icon

This table lists every icon name GNOME Shell 46.0 can show in two places: the idle row (the `quickSettings._indicators` glyphs) and the
Quick Settings grid (tiles, sliders, footer buttons). It also lists the names our own code hardcodes.

How to read it:
- **our icon** is the file `icons/dn-<our icon>-symbolic.svg`.
- **`—`** means the name is not mapped. The real icon passes through unchanged and is never blank.
- **Exact names only.** Every row holds one literal GNOME name, so a lookup table can be built row by row. There are no wildcards and no ranges.

Where each name came from (the note column):
- **live**: read with `org.gnome.Shell.Eval` from a nested 46.0 shell on this machine. It is a desktop with wired network, no active VPN, power profiles, headphone output, and no Wi-Fi, Bluetooth or battery hardware.
- **src**: taken from the GNOME 46 sources (`gresource extract /usr/lib/gnome-shell/libshell-14.so /org/gnome/shell/ui/status/<file>.js`). These cover states or hardware this machine can't show.

`*-acquiring` states last only a few seconds, so they are deliberately not mapped.

## Where the name comes from: `icon-name` or `gicon` only

Most real items set `icon-name`, and St derives a matching `Gio.ThemedIcon` gicon from it. For those, the name is simply `icon-name`.
A few sources set **only `gicon`**: their `icon-name` is `null`, and the name has to be read from `gicon`. That is why Task 2 needs
`iconNameOf(iconName, gicon)`, which returns `icon-name` if set, else `gicon.names[0]` when the gicon is a `Gio.ThemedIcon`, else `null`:

- **Battery**: the `PowerToggle` tile and the idle-row battery glyph (`system.js` `_sync()`, ~lines 75-100; the indicator
  copies it with `set({gicon, fallback_icon_name})`). It sets `gicon = new Gio.ThemedIcon({name: 'battery-level-<N>[-charging]-symbolic',
  use_default_fallbacks: false})` and `fallback_icon_name =` the UPower `IconName`. The name to map is `gicon.names[0]`, the only name
  because there are no default fallbacks. St uses `fallback_icon_name` only when the gicon lookup fails. The UPower names are in the
  table too, so either path maps.
- **Settings footer button** (`system.js` `SettingsItem`): `child.gicon` is the Settings app's `get_icon()`. Live it is the
  `Gio.ThemedIcon` `org.gnome.Settings`, so the name to map is `gicon.names[0]` = `org.gnome.Settings`.
- **Third-party and extension tray icons** (AppIndicator, tiling-assistant, …): arbitrary gicons, often `Gio.FileIcon` (live:
  tiling-assistant is a `Gio.FileIcon`). There is no name to map.

Rule: a gicon that is **not** a `Gio.ThemedIcon` is intentionally **not mapped** and passes through unchanged. That covers `Gio.FileIcon`,
`Gio.BytesIcon`, `Gio.EmblemedIcon`, and app icons that resolve to a file (for example a `.desktop` file with an absolute `Icon=` path).
Third-party tray and notification icons are not targeted: no row in the table is a third-party name. A third-party item that reuses
one of the GNOME names below as a themed icon does get our glyph, and that is fine.

Bluetooth device rows live in the real Bluetooth submenu, which is not one of our tiles. Each row binds the BlueZ device `icon` string
(for example `audio-headset`) to `icon-name`, not gicon. Those names are not mapped.

## Table

| real GNOME icon name | our icon name | note |
|---|---|---|
| **Wi-Fi** (`network.js`, strength buckets from `signalToIcon`) | | |
| network-wireless-signal-excellent-symbolic | wifi | src, strength >= 80 |
| network-wireless-signal-good-symbolic | wifi-2 | src, strength 50-79 |
| network-wireless-signal-ok-symbolic | wifi-2 | src, strength 40-49 |
| network-wireless-signal-weak-symbolic | wifi-1 | src, strength 20-39 |
| network-wireless-signal-none-symbolic | wifi-0 | src, strength < 20, or not connected |
| network-wireless-disabled-symbolic | wifi-off | src, radio off |
| network-wireless-no-route-symbolic | network-offline | src, connected but no internet |
| network-wireless-offline-symbolic | network-offline | src |
| network-wireless-symbolic | wifi | src, menu header |
| network-wireless-acquiring-symbolic | — | src, pass-through: transient |
| network-wireless-hotspot-symbolic | — | src, pass-through: rare |
| network-wireless-encrypted-symbolic | — | src, pass-through: submenu (lock badge on access-point rows in the real Wi-Fi menu) |
| network-workgroup-symbolic | — | src, pass-through: rare (ad-hoc Wi-Fi) |
| **Wired** (`network.js`) | | |
| network-wired-symbolic | wired | live: NMWiredToggle and idle glyph |
| network-wired-disconnected-symbolic | wired-off | src |
| network-wired-no-route-symbolic | network-offline | src |
| network-wired-acquiring-symbolic | — | src, pass-through: transient |
| network-error-symbolic | — | src, pass-through: notification (the "Connection failed" notification icon) |
| **VPN** (`network.js`) | | |
| network-vpn-symbolic | vpn | src, VPN connected; menu header |
| network-vpn-disabled-symbolic | vpn-off | live: NMVpnToggle, no VPN active |
| network-vpn-acquiring-symbolic | — | src, pass-through: transient |
| **Mobile broadband / BT tether** (`network.js`, `signalToIcon` buckets) | | |
| network-cellular-signal-excellent-symbolic | — | src, pass-through: rare |
| network-cellular-signal-good-symbolic | — | src, pass-through: rare |
| network-cellular-signal-ok-symbolic | — | src, pass-through: rare |
| network-cellular-signal-weak-symbolic | — | src, pass-through: rare |
| network-cellular-signal-none-symbolic | — | src, pass-through: rare |
| network-cellular-connected-symbolic | — | src, pass-through: rare |
| network-cellular-disabled-symbolic | — | src, pass-through: rare |
| network-cellular-acquiring-symbolic | — | src, pass-through: transient |
| network-cellular-symbolic | — | src, pass-through: rare (menu header) |
| **Bluetooth** (`bluetooth.js`) | | |
| bluetooth-active-symbolic | bluetooth | live: idle glyph, hidden because there is no adapter |
| bluetooth-disabled-symbolic | bluetooth-off | live: BluetoothToggle, hidden because there is no adapter |
| bluetooth-acquiring-symbolic | — | src, pass-through: transient |
| **Airplane mode** (`rfkill.js`) | | |
| airplane-mode-symbolic | airplane | live: RfkillToggle and idle glyph, hidden because there is no rfkill |
| **Sound output** (`volume.js`, OutputStreamSlider `_icons`) | | |
| audio-volume-overamplified-symbolic | volume | src |
| audio-volume-high-symbolic | volume | live: OutputIndicator idle glyph |
| audio-volume-medium-symbolic | volume-medium | src |
| audio-volume-low-symbolic | volume-low | src |
| audio-volume-muted-symbolic | volume-muted | src, muted or volume 0 |
| audio-headphones-symbolic | headphones | live: OutputStreamSlider icon on this machine |
| **Sound input** (`volume.js`, InputStreamSlider `_icons`) | | |
| audio-input-microphone-symbolic | mic | live: InputStreamSlider menu header |
| microphone-sensitivity-high-symbolic | mic | src |
| microphone-sensitivity-medium-symbolic | mic | src |
| microphone-sensitivity-low-symbolic | mic | live: InputIndicator, hidden until an app records |
| microphone-sensitivity-muted-symbolic | mic-off | src |
| **Display** | | |
| display-brightness-symbolic | sun | live: BrightnessItem and KeyboardBrightnessToggle, both hidden here |
| keyboard-brightness-off-symbolic | — | src backlight.js, pass-through: rare |
| keyboard-brightness-medium-symbolic | — | src backlight.js, pass-through: rare |
| keyboard-brightness-high-symbolic | — | src backlight.js, pass-through: rare |
| night-light-symbolic | sun | live: NightLightToggle and idle glyph (the mockup's "Night Light" tile uses the sun) |
| dark-mode-symbolic | moon | live: DarkModeToggle; same name on and off, cycled live |
| rotation-allowed-symbolic | — | live: RotationToggle, pass-through: rare (no accelerometer) |
| rotation-locked-symbolic | — | src, pass-through: rare |
| **Power profiles** (`powerProfiles.js`) | | |
| power-profile-performance-symbolic | profile-performance | live: PowerProfilesToggle on this machine |
| power-profile-balanced-symbolic | power | src (the mockup's "Balanced" tile uses the power glyph) |
| power-profile-power-saver-symbolic | profile-saver | src |
| **Battery, from the gicon** (`system.js`: `battery-level-${10*floor(pct/10)}[-charging]-symbolic`; buckets 0-10, 20-30, 40-60, 70-100) | | |
| battery-level-0-symbolic | battery-empty | src, 0-9 % |
| battery-level-10-symbolic | battery-empty | src, 10-19 % |
| battery-level-20-symbolic | battery-low | src |
| battery-level-30-symbolic | battery-low | src |
| battery-level-40-symbolic | battery-half | src |
| battery-level-50-symbolic | battery-half | src |
| battery-level-60-symbolic | battery-half | src |
| battery-level-70-symbolic | battery | src |
| battery-level-80-symbolic | battery | src |
| battery-level-90-symbolic | battery | src |
| battery-level-100-symbolic | battery | src, discharging at 100 % |
| battery-level-100-charged-symbolic | battery | src, state FULLY_CHARGED, or CHARGING at 100 % (GNOME then sends `-charged`, never `battery-level-100-charging`) |
| battery-level-0-charging-symbolic | battery-charging | src |
| battery-level-10-charging-symbolic | battery-charging | src |
| battery-level-20-charging-symbolic | battery-charging | src |
| battery-level-30-charging-symbolic | battery-charging | src |
| battery-level-40-charging-symbolic | battery-charging | src |
| battery-level-50-charging-symbolic | battery-charging | src |
| battery-level-60-charging-symbolic | battery-charging | src |
| battery-level-70-charging-symbolic | battery-charging | src |
| battery-level-80-charging-symbolic | battery-charging | src |
| battery-level-90-charging-symbolic | battery-charging | src |
| **Battery, from the UPower `IconName`** (`fallback_icon_name`) | | |
| battery-full-symbolic | battery | UPower |
| battery-full-charged-symbolic | battery | UPower |
| battery-full-charging-symbolic | battery-charging | UPower |
| battery-good-symbolic | battery | UPower |
| battery-good-charging-symbolic | battery-charging | UPower |
| battery-low-symbolic | battery-low | UPower |
| battery-low-charging-symbolic | battery-charging | UPower |
| battery-caution-symbolic | battery-empty | UPower |
| battery-caution-charging-symbolic | battery-charging | UPower |
| battery-empty-symbolic | battery-empty | UPower |
| battery-empty-charging-symbolic | battery-charging | UPower |
| battery-missing-symbolic | — | UPower, pass-through: rare |
| **Footer and system** | | |
| system-shutdown-symbolic | power | live: ShutdownItem footer; also the idle glyph when there is no battery |
| system-lock-screen-symbolic | lock | live: LockItem footer |
| org.gnome.Settings | settings | live: SettingsItem footer. gicon only (the Settings app's own ThemedIcon) |
| screenshooter-symbolic | record | live: ScreenshotItem footer (the mockup's "Record" tile is the camera glyph) |
| background-app-ghost-symbolic | — | live: BackgroundAppsToggle header, pass-through: rare |
| go-next-symbolic | — | live: menu-toggle arrows, pass-through: chevron (the mockup's "›" is a text glyph) |
| **Privacy and other idle glyphs** | | |
| media-record-symbolic | record | live: RemoteAccessApplet idle glyph, hidden until recording |
| camera-web-symbolic | record | live: camera-in-use idle glyph, hidden |
| location-services-active-symbolic | location | live: location idle glyph, hidden |
| thunderbolt-symbolic | — | live, pass-through: rare |
| thunderbolt-acquiring-symbolic | — | src, pass-through: transient |
| channel-insecure-symbolic | — | live, pass-through: debug (appears only in `--unsafe-mode` sessions) |
| **GNOME's own tray entries** (extra `statusArea` items) | | |
| screen-shared-symbolic | — | live: ScreenSharingIndicator, pass-through: tray |
| screencast-stop-symbolic | — | live: ScreenRecording/ScreenSharing stop button, pass-through: tray |
| message-indicator-symbolic | bell | live: dateMenu unread dot |
| **Hardcoded in our code** | | |
| media-playback-start-symbolic | play | ours: lib/notch.js media card |
| media-playback-pause-symbolic | pause | ours: lib/notch.js |
| media-skip-backward-symbolic | prev | ours: lib/notch.js |
| media-skip-forward-symbolic | next | ours: lib/notch.js |
| audio-x-generic-symbolic | music | ours: lib/notch.js art placeholder |
| application-x-executable-symbolic | app | ours: tray fallback in lib/panelIndicatorProxy.js (the mockup's overview grid) |

Shipped but not mapped from any GNOME name: `chat` and `cloud` (examples from the mockup's tray).

**Charging is deliberately one glyph.** Every `-charging` level (0-90) maps to `battery-charging`, so a battery charging at 90 % looks the
same as one charging at 10 %. The bolt takes the place of the level bar; the percentage stays visible as the battery tile's title, which
is bound to the real item. One charging glyph per level bucket would mean drawing three more icons, which this set does not do.

## Glyph language for the designed states

Mockup geometry is used verbatim for wifi, wired (the mockup's "Desktop PC" network glyph), volume, battery, bluetooth, moon, sun,
power, record, lock, settings, vpn, bell, chat, cloud, prev, pause, next and app (the overview grid).
The designed states keep the 24x24 grid, the 1.65 stroke, and round caps and joins:
- **Inactive parts** are drawn at opacity .35 (Wi-Fi levels, volume levels).
- **"Off"** is the dimmed glyph plus a solid `M4 4l16 16` slash: wifi-off, wired-off, vpn-off, bluetooth-off, mic-off, and network-offline (a dimmed cloud).
