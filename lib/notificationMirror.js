import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Urgency} from 'resource:///org/gnome/shell/ui/messageTray.js';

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

        // Deferred to an idle callback rather than run here directly: the
        // caller (extension.js) does `new NotificationMirror(...)` then
        // `.connect('notification-added', ...)` on the very next line —
        // synchronously, before control ever returns to the main loop. If
        // existing sources (and any already-queued, unacknowledged
        // notification on them — see _addSource()'s catch-up) were
        // processed right here instead, _onNotificationAdded() would fire
        // with this._listeners still empty, silently dropping that
        // notification from the island instead of just suppressing its
        // native banner. Queuing this for idle guarantees it runs after
        // the caller's connect(), exactly like a source discovered later
        // via 'source-added' always does.
        this._catchupIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._catchupIdleId = 0;
            for (const source of Main.messageTray.getSources())
                this._addSource(source);
            return GLib.SOURCE_REMOVE;
        });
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
        if (this._catchupIdleId) {
            GLib.Source.remove(this._catchupIdleId);
            this._catchupIdleId = 0;
        }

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
        // Only mirror what stock MessageTray would banner (same check as its
        // _onNotificationRequestBanner): never LOW urgency, and nothing while
        // banners are off (Do Not Disturb / per-app) unless CRITICAL. Left
        // unacknowledged, exactly as stock leaves them.
        if (notification.urgency === Urgency.LOW ||
            (!notification.source?.policy?.showBanners && notification.urgency !== Urgency.CRITICAL))
            return;

        if (this._suppressBanners)
            notification.acknowledged = true;

        for (const callback of this._listeners.values())
            callback(this, notification);
    }
}
