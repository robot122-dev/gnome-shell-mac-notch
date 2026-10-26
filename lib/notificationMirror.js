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

        for (const source of Main.messageTray.getSources())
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
        // Respect the same gating GNOME's own MessageTray applies before it
        // would show a banner (see messageTray.js's own
        // _onNotificationRequestBanner): source.policy.showBanners already
        // folds together both the global Do-Not-Disturb setting
        // (org.gnome.desktop.notifications show-banners) and the per-app
        // "Show banners" toggle (org.gnome.desktop.notifications.application
        // show-banners) depending on the source's policy class, so a single
        // check here mirrors exactly what the real tray would decide — a
        // notification we're not supposed to banner must not surface in the
        // pill either. CRITICAL notifications still get through, matching
        // that same carve-out.
        if (!notification.source.policy.showBanners && notification.urgency !== Urgency.CRITICAL)
            return;

        if (this._suppressBanners)
            notification.acknowledged = true;

        for (const callback of this._listeners.values())
            callback(this, notification);
    }
}
