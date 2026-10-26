import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {normalizeMetadata} from './formatting.js';

const BUS_NAME_PREFIX = 'org.mpris.MediaPlayer2.';
const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const OBJECT_PATH = '/org/mpris/MediaPlayer2';

/**
 * Watches every MPRIS player on the session bus and reports the
 * "most recently changed" one via the 'playback-changed' signal:
 * (title, artist, artUrl, status, positionMs, lengthMs), or
 * ('', '', '', 'Stopped', 0, 0) when no player is playing or paused.
 *
 * Only the 'playback-changed' signal is supported; connect()/disconnect()
 * mimic GObject's API (an id you pass back to disconnect) without pulling
 * in the GObject signal machinery for a single always-six-argument event.
 */
export class MediaSource {
    constructor() {
        this._players = new Map(); // busName -> {proxy, propsChangedId, lastChanged}
        this._activeBusName = null;
        this._listeners = new Map();
        this._nextListenerId = 1;
        this._destroyed = false;

        this._nameOwnerSubscription = Gio.DBus.session.signal_subscribe(
            'org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged',
            '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE,
            this._onNameOwnerChanged.bind(this));

        this._discoverExistingPlayers();
    }

    connect(signalName, callback) {
        const id = this._nextListenerId++;
        this._listeners.set(id, callback);
        return id;
    }

    disconnect(id) {
        this._listeners.delete(id);
    }

    playPause() {
        this._invoke('PlayPause');
    }

    next() {
        this._invoke('Next');
    }

    previous() {
        this._invoke('Previous');
    }

    destroy() {
        this._destroyed = true;

        if (this._nameOwnerSubscription) {
            Gio.DBus.session.signal_unsubscribe(this._nameOwnerSubscription);
            this._nameOwnerSubscription = 0;
        }

        for (const entry of this._players.values()) {
            if (entry.proxy && entry.propsChangedId)
                entry.proxy.disconnect(entry.propsChangedId);
        }
        this._players.clear();

        this._activeBusName = null;
        this._listeners.clear();
    }

    _emit(signalName, ...args) {
        for (const callback of this._listeners.values())
            callback(this, ...args);
    }

    _discoverExistingPlayers() {
        Gio.DBus.session.call(
            'org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
            'ListNames', null, new GLib.VariantType('(as)'),
            Gio.DBusCallFlags.NONE, -1, null, (connection, res) => {
                if (this._destroyed)
                    return;
                try {
                    const reply = connection.call_finish(res);
                    const [names] = reply.deepUnpack();
                    for (const name of names) {
                        if (name.startsWith(BUS_NAME_PREFIX))
                            this._addPlayer(name);
                    }
                } catch (e) {
                    logError(e, 'DynamicNotch: failed to list D-Bus names');
                }
            });
    }

    _onNameOwnerChanged(connection, sender, path, iface, signal, params) {
        const [name, oldOwner, newOwner] = params.deepUnpack();
        if (!name.startsWith(BUS_NAME_PREFIX))
            return;

        if (newOwner && !oldOwner)
            this._addPlayer(name);
        else if (!newOwner && oldOwner)
            this._removePlayer(name);
    }

    _addPlayer(busName) {
        if (this._players.has(busName))
            return;

        // Placeholder so a second NameOwnerChanged/ListNames hit for the same
        // name doesn't start a second proxy while this one is still connecting.
        const entry = {proxy: null, propsChangedId: 0, lastChanged: GLib.get_monotonic_time()};
        this._players.set(busName, entry);

        Gio.DBusProxy.new_for_bus(
            Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
            busName, OBJECT_PATH, PLAYER_IFACE, null, (source, res) => {
                if (this._destroyed)
                    return;

                // Torn down, or busName vanished and was re-added (a new
                // placeholder entry replaced this one) while connecting.
                // Compare object identity, not just has(busName): a stale
                // callback must never touch an entry it no longer owns, or
                // it leaks a proxy + g-properties-changed connection that
                // destroy()/_removePlayer() can't see (they only walk the
                // *current* map).
                if (this._players.get(busName) !== entry)
                    return;

                let proxy;
                try {
                    proxy = Gio.DBusProxy.new_for_bus_finish(res);
                } catch (e) {
                    logError(e, `DynamicNotch: failed to create MPRIS proxy for ${busName}`);
                    this._players.delete(busName);
                    return;
                }

                entry.proxy = proxy;
                entry.propsChangedId = proxy.connect('g-properties-changed',
                    () => this._onPropertiesChanged(busName));
                entry.lastChanged = GLib.get_monotonic_time();
                this._recompute();
            });
    }

    _removePlayer(busName) {
        const entry = this._players.get(busName);
        if (!entry)
            return;

        if (entry.proxy && entry.propsChangedId)
            entry.proxy.disconnect(entry.propsChangedId);
        this._players.delete(busName);

        if (this._activeBusName === busName)
            this._activeBusName = null;
        this._recompute();
    }

    _onPropertiesChanged(busName) {
        const entry = this._players.get(busName);
        if (!entry)
            return;
        entry.lastChanged = GLib.get_monotonic_time();
        this._recompute();
    }

    // Picks the most-recently-changed player that isn't Stopped (covers two
    // players both Playing: the one with the later event wins) and emits its
    // state. Excluding Stopped players keeps a stale "last touched" player
    // from masking another one that's still actively playing.
    _recompute() {
        let winner = null;
        for (const [busName, entry] of this._players) {
            if (!entry.proxy)
                continue;
            const status = entry.proxy.get_cached_property('PlaybackStatus')?.unpack() ?? 'Stopped';
            if (status === 'Stopped')
                continue;
            if (!winner || entry.lastChanged > winner.lastChanged)
                winner = {busName, entry, status};
        }

        if (!winner) {
            this._activeBusName = null;
            this._emit('playback-changed', '', '', '', 'Stopped', 0, 0);
            return;
        }

        this._activeBusName = winner.busName;

        const {title, artist, artUrl, lengthMs} = this._readMetadata(winner.entry.proxy);
        const positionVariant = winner.entry.proxy.get_cached_property('Position');
        const positionMs = positionVariant ? Math.round(positionVariant.unpack() / 1_000) : 0;

        this._emit('playback-changed', title, artist, artUrl ?? '', winner.status, positionMs, lengthMs);
    }

    // Metadata is a{sv}: proxy.get_cached_property('Metadata').deepUnpack()
    // peels the outer a{sv} box but each value is still the per-field content
    // Variant (e.g. type 's' or 'as') since deepUnpack doesn't resolve through
    // a 'v' boundary. normalizeMetadata expects a single .unpack() per field to
    // already be the final value, so resolve each field with deepUnpack() here
    // (needed for array fields like xesam:artist) before handing it over.
    _readMetadata(proxy) {
        const metadataVariant = proxy.get_cached_property('Metadata');
        if (!metadataVariant)
            return {title: 'Unknown', artist: '', artUrl: null, lengthMs: 0};

        const raw = metadataVariant.deepUnpack();
        const resolved = {};
        for (const [key, value] of Object.entries(raw))
            resolved[key] = {unpack: () => value.deepUnpack()};

        const {title, artist, artUrl} = normalizeMetadata(resolved);
        const lengthUs = raw['mpris:length']?.deepUnpack() ?? 0;
        return {title, artist, artUrl, lengthMs: Math.round(lengthUs / 1_000)};
    }

    _invoke(method) {
        const entry = this._activeBusName && this._players.get(this._activeBusName);
        if (!entry || !entry.proxy)
            return;

        entry.proxy.call(method, null, Gio.DBusCallFlags.NONE, -1, null, (proxy, res) => {
            try {
                proxy.call_finish(res);
            } catch (e) {
                logError(e, `DynamicNotch: ${method} failed`);
            }
        });
    }
}
