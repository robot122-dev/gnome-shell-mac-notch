import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Notch} from './lib/notch.js';
import {MediaSource} from './lib/mediaSource.js';

export default class DynamicNotchExtension extends Extension {
    enable() {
        const settings = this.getSettings();
        this._notch = new Notch(settings);

        this._mediaSource = null;
        this._mediaChangedId = null;
        if (settings.get_boolean('media-enabled')) {
            this._mediaSource = new MediaSource();
            this._notch.setMediaSource(this._mediaSource);
            this._mediaChangedId = this._mediaSource.connect('playback-changed',
                (source, title, artist, artUrl, status, positionMs, lengthMs) =>
                    this._notch.onMediaChanged(title, artist, artUrl, status, positionMs, lengthMs));
        }
    }

    disable() {
        if (this._mediaSource) {
            this._mediaSource.disconnect(this._mediaChangedId);
            this._mediaSource.destroy();
            this._mediaSource = null;
            this._mediaChangedId = null;
        }

        this._notch.destroy();
        this._notch = null;
    }
}
