// Pure helpers: no GNOME Shell imports, so they run under bare gjs.

export function formatTime(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export function normalizeMetadata(mprisMetadata) {
    const title = mprisMetadata['xesam:title']?.unpack() ?? 'Unknown';
    const artist = (mprisMetadata['xesam:artist']?.unpack() ?? []).join(', ');
    const artUrl = mprisMetadata['mpris:artUrl']?.unpack() ?? null;
    return {title, artist, artUrl};
}
