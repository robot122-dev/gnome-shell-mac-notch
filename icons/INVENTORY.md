# Icon inventory: real GNOME 46 icon -> island icon

Every icon name the idle row (`quickSettings._indicators` glyphs) and the
Quick Settings grid (tiles, sliders, footer buttons) can show on GNOME Shell
46.0, plus the names our own code hardcodes. "our icon" is the file
`icons/dn-<our icon>-symbolic.svg`; `—` means unmapped, so the real icon is
passed through unchanged (never blank).

Source column: **live** = read with `org.gnome.Shell.Eval` from a nested
46.0 shell on this machine (desktop: wired, VPN off, power profiles,
headphones output, no Wi-Fi/Bluetooth/battery hardware); **src** = from the
GNOME 46 sources (`gresource extract /usr/lib/gnome-shell/libshell-14.so
/org/gnome/shell/ui/status/<file>.js`) for states or hardware this machine
can't show. `*-acquiring` states are transient (seconds) and left unmapped on
purpose.

| real GNOME icon name | our icon name | note |
|---|---|---|
| network-wireless-signal-excellent-symbolic | wifi | src network.js (strength >= 80) |
| network-wireless-signal-good-symbolic | wifi-2 | src network.js (50-79) |
| network-wireless-signal-ok-symbolic | wifi-2 | src network.js (40-49) |
| network-wireless-signal-weak-symbolic | wifi-1 | src network.js (20-39) |
| network-wireless-signal-none-symbolic | wifi-0 | src network.js (< 20, or not connected) |
| network-wireless-disabled-symbolic | wifi-off | src network.js (radio off) |
| network-wireless-no-route-symbolic | network-offline | src network.js (connected, no internet) |
| network-wireless-offline-symbolic | network-offline | src network.js |
| network-wireless-symbolic | wifi | src network.js (menu header) |
| network-wireless-acquiring-symbolic | — | src network.js, transient |
| network-wireless-hotspot-symbolic | — | src network.js, rare |
| network-wired-symbolic | wired | live (NMWiredToggle + idle glyph) |
| network-wired-disconnected-symbolic | wired-off | src network.js |
| network-wired-no-route-symbolic | network-offline | src network.js |
| network-wired-acquiring-symbolic | — | src network.js, transient |
| network-vpn-symbolic | vpn | src network.js (VPN connected; menu header) |
| network-vpn-disabled-symbolic | vpn-off | live (NMVpnToggle, no VPN active) |
| network-vpn-acquiring-symbolic | — | src network.js, transient |
| network-cellular-*-symbolic | — | src network.js (modem / BT tether), rare |
| bluetooth-active-symbolic | bluetooth | live (idle glyph, hidden: no adapter) / src bluetooth.js |
| bluetooth-disabled-symbolic | bluetooth-off | live (BluetoothToggle, hidden: no adapter) |
| bluetooth-acquiring-symbolic | — | src bluetooth.js, transient |
| airplane-mode-symbolic | airplane | live (RfkillToggle + idle glyph, hidden: no rfkill) |
| audio-volume-high-symbolic | volume | live (OutputIndicator idle glyph) |
| audio-volume-overamplified-symbolic | volume | src volume.js |
| audio-volume-medium-symbolic | volume-medium | src volume.js |
| audio-volume-low-symbolic | volume-low | src volume.js |
| audio-volume-muted-symbolic | volume-muted | src volume.js |
| audio-headphones-symbolic | headphones | live (OutputStreamSlider icon on this machine) |
| audio-input-microphone-symbolic | mic | live (InputStreamSlider menu header) / src volume.js |
| microphone-sensitivity-high-symbolic | mic | src volume.js |
| microphone-sensitivity-medium-symbolic | mic | src volume.js |
| microphone-sensitivity-low-symbolic | mic | live (InputIndicator, hidden until an app records) |
| microphone-sensitivity-muted-symbolic | mic-off | src volume.js |
| display-brightness-symbolic | sun | live (BrightnessItem, KeyboardBrightnessToggle; hidden here) |
| keyboard-brightness-{off,medium,high}-symbolic | — | src backlight.js, rare |
| night-light-symbolic | sun | live (NightLightToggle + idle glyph; mockup "Night Light" tile uses the sun) |
| dark-mode-symbolic | moon | live (DarkModeToggle; same name when on/off, cycled live) |
| power-profile-balanced-symbolic | power | src powerProfiles.js (mockup "Balanced" tile uses the power glyph) |
| power-profile-performance-symbolic | profile-performance | live (PowerProfilesToggle on this machine) |
| power-profile-power-saver-symbolic | profile-saver | src powerProfiles.js |
| battery-level-{70,80,90,100}-symbolic | battery | src system.js (`battery-level-${10*floor(pct/10)}`) |
| battery-level-100-charged-symbolic | battery | src system.js (full / charged) |
| battery-level-{40,50,60}-symbolic | battery-half | src system.js |
| battery-level-{20,30}-symbolic | battery-low | src system.js |
| battery-level-{0,10}-symbolic | battery-empty | src system.js |
| battery-level-{0..90}-charging-symbolic | battery-charging | src system.js |
| battery-{full,good}[-charging\|-charged]-symbolic | battery / battery-charging | UPower `IconName`, used as fallback_icon_name |
| battery-low[-charging]-symbolic | battery-low / battery-charging | UPower fallback |
| battery-{caution,empty}[-charging]-symbolic | battery-empty / battery-charging | UPower fallback |
| battery-missing-symbolic | — | UPower fallback, rare |
| system-shutdown-symbolic | power | live (ShutdownItem footer; idle glyph when no battery) |
| system-lock-screen-symbolic | lock | live (LockItem footer) |
| org.gnome.Settings | settings | live (SettingsItem footer: the Settings app's own gicon, a ThemedIcon) |
| screenshooter-symbolic | record | live (ScreenshotItem footer; mockup "Record" tile = camera glyph) |
| media-record-symbolic | record | live (RemoteAccessApplet idle glyph, hidden until recording) |
| camera-web-symbolic | record | live (camera-in-use idle glyph, hidden) |
| location-services-active-symbolic | location | live (location idle glyph, hidden) |
| thunderbolt-symbolic, thunderbolt-acquiring-symbolic | — | live/src thunderbolt.js, rare |
| rotation-allowed-symbolic, rotation-locked-symbolic | — | live (RotationToggle, hidden: no accelerometer) |
| background-app-ghost-symbolic | — | live (BackgroundAppsToggle header) |
| go-next-symbolic | — | live (menu-toggle arrows; the mockup's "›" is a text glyph) |
| channel-insecure-symbolic | — | live, only in `--unsafe-mode` sessions |
| message-indicator-symbolic | bell | live (dateMenu unread dot) |
| media-playback-start-symbolic | play | ours (lib/notch.js media card) |
| media-playback-pause-symbolic | pause | ours (lib/notch.js) |
| media-skip-backward-symbolic | prev | ours (lib/notch.js) |
| media-skip-forward-symbolic | next | ours (lib/notch.js) |
| audio-x-generic-symbolic | music | ours (lib/notch.js art placeholder) |
| application-x-executable-symbolic | app | ours (tray fallback, lib/panelIndicatorProxy.js; the mockup's overview grid) |

Shipped but not mapped from a GNOME name (mockup tray examples): `chat`,
`cloud`. Third-party tray and notification icons are never mapped.

## Glyph language for the designed states

Mockup geometry is used verbatim for wifi, wired (the mockup's "Desktop PC"
network glyph), volume, battery, bluetooth, moon, sun, power, record, lock,
settings, vpn, bell, chat, cloud, prev, pause, next, app (overview grid).
Designed states keep the 24x24 grid, 1.65 stroke and round caps/joins:
inactive parts are drawn at opacity .35 (wifi levels, volume levels); "off"
is the dimmed glyph plus a solid `M4 4l16 16` slash (wifi-off, wired-off,
vpn-off, bluetooth-off, mic-off, network-offline = dimmed cloud).
