// Pure helpers: no GNOME Shell imports, so they run under bare gjs.

export function normalizeMetadata(mprisMetadata) {
    const title = mprisMetadata['xesam:title']?.unpack() ?? 'Unknown';
    const artist = (mprisMetadata['xesam:artist']?.unpack() ?? []).join(', ');
    const artUrl = mprisMetadata['mpris:artUrl']?.unpack() ?? null;
    return {title, artist, artUrl};
}
