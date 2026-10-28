// lib/icons.js
// Real GNOME icon name -> the island's own icon (icons/dn-<name>-symbolic.svg).
// GNOME 46 gives extensions no icon-theme registration (St keeps the theme
// private), so our icons are loaded as Gio.FileIcon: St recolours a FileIcon
// whose path ends in -symbolic.svg exactly like a themed symbolic icon, given
// `-st-icon-style: symbolic` and a CSS `color`. Pure at module load (Gio/GLib
// only) so tests/icons.test.js runs under plain gjs.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// One literal row per name, mirroring icons/INVENTORY.md (the test checks both
// ways). Anything not listed is deliberately unmapped and passes through.
export const ICON_MAP = [
    // Wi-Fi
    ['network-wireless-signal-excellent-symbolic', 'wifi'],
    ['network-wireless-signal-good-symbolic', 'wifi-2'],
    ['network-wireless-signal-ok-symbolic', 'wifi-2'],
    ['network-wireless-signal-weak-symbolic', 'wifi-1'],
    ['network-wireless-signal-none-symbolic', 'wifi-0'],
    ['network-wireless-disabled-symbolic', 'wifi-off'],
    ['network-wireless-no-route-symbolic', 'network-offline'],
    ['network-wireless-offline-symbolic', 'network-offline'],
    ['network-wireless-symbolic', 'wifi'],

    // Wired
    ['network-wired-symbolic', 'wired'],
    ['network-wired-disconnected-symbolic', 'wired-off'],
    ['network-wired-no-route-symbolic', 'network-offline'],

    // VPN
    ['network-vpn-symbolic', 'vpn'],
    ['network-vpn-disabled-symbolic', 'vpn-off'],


    // Bluetooth
    ['bluetooth-active-symbolic', 'bluetooth'],
    ['bluetooth-disabled-symbolic', 'bluetooth-off'],

    // Airplane mode
    ['airplane-mode-symbolic', 'airplane'],

    // Sound output
    ['audio-volume-overamplified-symbolic', 'volume'],
    ['audio-volume-high-symbolic', 'volume'],
    ['audio-volume-medium-symbolic', 'volume-medium'],
    ['audio-volume-low-symbolic', 'volume-low'],
    ['audio-volume-muted-symbolic', 'volume-muted'],
    ['audio-headphones-symbolic', 'headphones'],

    // Sound input
    ['audio-input-microphone-symbolic', 'mic'],
    ['microphone-sensitivity-high-symbolic', 'mic'],
    ['microphone-sensitivity-medium-symbolic', 'mic'],
    ['microphone-sensitivity-low-symbolic', 'mic'],
    ['microphone-sensitivity-muted-symbolic', 'mic-off'],

    // Display
    ['display-brightness-symbolic', 'sun'],
    ['night-light-symbolic', 'sun'],
    ['dark-mode-symbolic', 'moon'],

    // Power profiles
    ['power-profile-performance-symbolic', 'profile-performance'],
    ['power-profile-balanced-symbolic', 'power'],
    ['power-profile-power-saver-symbolic', 'profile-saver'],

    // Battery, from the gicon
    ['battery-level-0-symbolic', 'battery-empty'],
    ['battery-level-10-symbolic', 'battery-empty'],
    ['battery-level-20-symbolic', 'battery-low'],
    ['battery-level-30-symbolic', 'battery-low'],
    ['battery-level-40-symbolic', 'battery-half'],
    ['battery-level-50-symbolic', 'battery-half'],
    ['battery-level-60-symbolic', 'battery-half'],
    ['battery-level-70-symbolic', 'battery'],
    ['battery-level-80-symbolic', 'battery'],
    ['battery-level-90-symbolic', 'battery'],
    ['battery-level-100-symbolic', 'battery'],
    ['battery-level-100-charged-symbolic', 'battery'],
    ['battery-level-0-charging-symbolic', 'battery-charging'],
    ['battery-level-10-charging-symbolic', 'battery-charging'],
    ['battery-level-20-charging-symbolic', 'battery-charging'],
    ['battery-level-30-charging-symbolic', 'battery-charging'],
    ['battery-level-40-charging-symbolic', 'battery-charging'],
    ['battery-level-50-charging-symbolic', 'battery-charging'],
    ['battery-level-60-charging-symbolic', 'battery-charging'],
    ['battery-level-70-charging-symbolic', 'battery-charging'],
    ['battery-level-80-charging-symbolic', 'battery-charging'],
    ['battery-level-90-charging-symbolic', 'battery-charging'],

    // Battery, from the UPower `IconName`
    ['battery-full-symbolic', 'battery'],
    ['battery-full-charged-symbolic', 'battery'],
    ['battery-full-charging-symbolic', 'battery-charging'],
    ['battery-good-symbolic', 'battery'],
    ['battery-good-charging-symbolic', 'battery-charging'],
    ['battery-low-symbolic', 'battery-low'],
    ['battery-low-charging-symbolic', 'battery-charging'],
    ['battery-caution-symbolic', 'battery-empty'],
    ['battery-caution-charging-symbolic', 'battery-charging'],
    ['battery-empty-symbolic', 'battery-empty'],
    ['battery-empty-charging-symbolic', 'battery-charging'],

    // Footer and system
    ['system-shutdown-symbolic', 'power'],
    ['system-lock-screen-symbolic', 'lock'],
    ['org.gnome.Settings', 'settings'],
    ['screenshooter-symbolic', 'record'],

    // Privacy and other idle glyphs
    ['media-record-symbolic', 'record'],
    ['camera-web-symbolic', 'record'],
    ['location-services-active-symbolic', 'location'],

    // GNOME's own tray entries
    ['message-indicator-symbolic', 'bell'],

    // Hardcoded in our code
    ['media-playback-start-symbolic', 'play'],
    ['media-playback-pause-symbolic', 'pause'],
    ['media-skip-backward-symbolic', 'prev'],
    ['media-skip-forward-symbolic', 'next'],
    ['audio-x-generic-symbolic', 'music'],
    ['application-x-executable-symbolic', 'app'],
];

const _byName = new Map(ICON_MAP);

/**
 * @param {?string} name a real GNOME icon name
 * @returns {?string} our icon name (no `dn-` prefix / `-symbolic` suffix), or
 *     null when unmapped (the real icon then shows unchanged)
 */
export function mapIcon(name) {
    return _byName.get(name) ?? null;
}

const _iconsDir = GLib.Uri.resolve_relative(import.meta.url, '../icons/', GLib.UriFlags.NONE);
const _gicons = new Map();

/**
 * @param {string} name our icon name, e.g. 'wifi'
 * @returns {Gio.FileIcon} one cached FileIcon per name
 */
export function ourGicon(name) {
    let icon = _gicons.get(name);
    if (!icon) {
        icon = new Gio.FileIcon({file: Gio.File.new_for_uri(`${_iconsDir}dn-${name}-symbolic.svg`)});
        _gicons.set(name, icon);
    }
    return icon;
}

/**
 * The real icon's name: `iconName` if set, else the first name of a
 * Gio.ThemedIcon gicon (battery, Settings), else null (FileIcon, app icons...).
 * @param {?string} iconName
 * @param {?Gio.Icon} gicon
 * @returns {?string}
 */
export function iconNameOf(iconName, gicon) {
    if (iconName)
        return iconName;
    return gicon instanceof Gio.ThemedIcon ? gicon.names[0] ?? null : null;
}

/**
 * Keeps `proxyIcon` showing `source`'s icon: our glyph when the real name is
 * mapped, otherwise the real `icon-name`/`gicon` unchanged (never blank).
 * Updates live; the connections on `source` are tied to `proxyIcon`'s lifetime.
 * @param {GObject.Object} source real object with `icon-name` and/or `gicon`
 * @param {St.Icon} proxyIcon
 */
export function bindMappedIcon(source, proxyIcon) {
    const sync = () => {
        const iconName = source.icon_name ?? null;
        const gicon = source.gicon ?? null;
        const ours = mapIcon(iconNameOf(iconName, gicon));
        if (ours) {
            proxyIcon.icon_name = null;
            proxyIcon.gicon = ourGicon(ours);
        } else if (iconName) {
            // Clear the other property explicitly: don't rely on St's setter to drop a stale gicon.
            proxyIcon.gicon = null;
            proxyIcon.icon_name = iconName;
        } else {
            proxyIcon.icon_name = null;
            proxyIcon.gicon = gicon;
        }
    };
    sync();
    source.connectObject('notify::icon-name', sync, 'notify::gicon', sync, proxyIcon);
}
