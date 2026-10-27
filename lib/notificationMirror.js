import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/**
 * Mirrors every MessageTray notification into a single 'notification-added'
 * event. Connects to Main.messageTray's 'source-added' plus each individual
 * source's own 'notification-added' (sources that already existed before
 * construction are picked up via messageTray.getSources()).
 *
 * connect()/disconnect() mimic GObject's API (an id you pass back to
 * disconnect), same hand-rolled pub-sub as MediaSource, since there's only
 * one signal to support.
 */
export class NotificationMirror {
    constructor(suppressBanners) {
        this._suppressBanners = suppressBanners;
        this._listeners = new Map();
        this._nextListenerId = 1;
        // sourceId (object) -> {source, addedId, destroyId}
        this._sources = new Map();

        this._sourceAddedId = Main.messageTray.connect('source-added',
            (tray, source) => this._addSource(source));

        const existing = Main.messageTray.getSources();
        for (const source of existing)
            this._addSource(source);
    }

    connect(signalName, callback) {
        const id = this._nextListenerId++;
        this._listeners.set(id, callback);
        return id;
    }

    disconnect(id) {
        this._listeners.delete(id);
    }

    setSuppressBanners(value) {
        this._suppressBanners = value;
    }

    destroy() {
        Main.messageTray.disconnect(this._sourceAddedId);
        this._sourceAddedId = null;

        for (const {source, addedId, destroyId} of this._sources.values()) {
            source.disconnect(addedId);
            source.disconnect(destroyId);
        }
        this._sources.clear();
        this._listeners.clear();
    }

    _addSource(source) {
        if (this._sources.has(source))
            return;

        const addedId = source.connect('notification-added',
            (src, notification) => this._onNotificationAdded(notification));
        // A source is destroyed (its app quit, or the tray expired it) well
        // before disable() runs; drop our entry then or destroy() would try
        // to disconnect ids that no longer exist.
        const destroyId = source.connect('destroy', () => this._removeSource(source));

        this._sources.set(source, {source, addedId, destroyId});

        // Catch up on any still-unacknowledged notification already on this
        // source — e.g. it was sent while the extension was disabled, or
        // while this source itself predated our 'source-added' listener.
        // Live-verified gap (see task-2 report): without this, such a
        // notification keeps its original unacknowledged state and still
        // pops its native banner once MessageTray gets to it, even with
        // suppress-banners on, since 'notification-added' already fired
        // for it before we were listening. Already-acknowledged ones
        // (shown/dismissed/expired already) are skipped so re-discovering
        // a source doesn't re-mirror its old history as if new.
        for (const notification of source.notifications) {
            if (!notification.acknowledged)
                this._onNotificationAdded(notification);
        }
    }

    _removeSource(source) {
        const entry = this._sources.get(source);
        if (!entry)
            return;
        source.disconnect(entry.addedId);
        source.disconnect(entry.destroyId);
        this._sources.delete(source);
    }

    _onNotificationAdded(notification) {
        if (this._suppressBanners)
            notification.acknowledged = true;

        for (const callback of this._listeners.values())
            callback(this, notification);
    }
}
