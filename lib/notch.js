import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {formatTime} from './formatting.js';

const PROGRESS_BAR_WIDTH = 180;

/**
 * Pill button in the top-bar center box, with a popup menu that shows
 * whatever content the current state provides. Idle has nothing to show,
 * so the pill does nothing when clicked/hovered in that state.
 */
export class Notch {
    constructor(settings) {
        this._settings = settings;
        this._state = 'idle';
        this._content = null;
        this._mediaSource = null;

        this._button = new St.Button({
            style_class: 'dynamic-notch-pill',
            reactive: true,
            can_focus: true,
            track_hover: true,
        });
        Main.panel._centerBox.insert_child_at_index(this._button, 0);

        this._menu = new PopupMenu.PopupMenu(this._button, 0.5, St.Side.TOP);
        this._menu.actor.add_style_class_name('panel-menu');
        Main.uiGroup.add_child(this._menu.actor);
        this._menu.actor.hide();
        Main.panel.menuManager.addMenu(this._menu);

        const onActivate = () => {
            if (this._state === 'idle')
                return;
            this._menu.toggle();
        };
        this._button.connect('clicked', onActivate);
        this._button.connect('enter-event', onActivate);
    }

    /**
     * Lets the media card's play/pause/next/previous buttons act on the
     * player MediaSource is currently tracking. Pass null when media is
     * disabled or the extension is tearing down.
     * @param {import('./mediaSource.js').MediaSource|null} mediaSource
     */
    setMediaSource(mediaSource) {
        this._mediaSource = mediaSource;
    }

    /**
     * Renders (or clears) the now-playing card from a MediaSource
     * 'playback-changed' event.
     * @param {string} title
     * @param {string} artist
     * @param {string} artUrl unused placeholder for now; art rendering is a
     *   future enhancement (shortcut: no async texture loading here yet)
     * @param {'Playing'|'Paused'|'Stopped'} status
     * @param {number} positionMs
     * @param {number} lengthMs
     */
    onMediaChanged(title, artist, artUrl, status, positionMs, lengthMs) {
        if (status === 'Stopped') {
            this.setState('idle');
            return;
        }

        this.setState('media', this._buildMediaCard(title, artist, status, positionMs, lengthMs));
    }

    _buildMediaCard(title, artist, status, positionMs, lengthMs) {
        const card = new St.BoxLayout({
            style_class: 'dynamic-notch-media-card',
            vertical: false,
        });

        const art = new St.Icon({
            style_class: 'dynamic-notch-media-art',
            icon_name: 'audio-x-generic-symbolic',
            icon_size: 48,
        });
        card.add_child(art);

        const info = new St.BoxLayout({
            style_class: 'dynamic-notch-media-info',
            vertical: true,
            x_expand: true,
        });
        info.add_child(new St.Label({style_class: 'dynamic-notch-media-title', text: title || 'Unknown'}));
        info.add_child(new St.Label({style_class: 'dynamic-notch-media-artist', text: artist || ''}));

        const progressTrack = new St.Widget({style_class: 'dynamic-notch-media-progress-track'});
        progressTrack.set_width(PROGRESS_BAR_WIDTH);
        const fraction = lengthMs > 0 ? Math.min(Math.max(positionMs / lengthMs, 0), 1) : 0;
        const progressFill = new St.Widget({style_class: 'dynamic-notch-media-progress-fill'});
        progressFill.set_width(Math.round(PROGRESS_BAR_WIDTH * fraction));
        progressTrack.add_child(progressFill);
        info.add_child(progressTrack);

        info.add_child(new St.Label({
            style_class: 'dynamic-notch-media-time',
            text: `${formatTime(positionMs)} / ${formatTime(lengthMs)}`,
        }));

        card.add_child(info);
        card.add_child(this._buildMediaControls(status));

        return card;
    }

    _buildMediaControls(status) {
        const controls = new St.BoxLayout({style_class: 'dynamic-notch-media-controls', vertical: false});

        const previousButton = new St.Button({
            style_class: 'dynamic-notch-media-button',
            child: new St.Icon({icon_name: 'media-skip-backward-symbolic'}),
        });
        previousButton.connect('clicked', () => this._mediaSource?.previous());

        const playPauseButton = new St.Button({
            style_class: 'dynamic-notch-media-button',
            child: new St.Icon({
                icon_name: status === 'Playing' ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic',
            }),
        });
        playPauseButton.connect('clicked', () => this._mediaSource?.playPause());

        const nextButton = new St.Button({
            style_class: 'dynamic-notch-media-button',
            child: new St.Icon({icon_name: 'media-skip-forward-symbolic'}),
        });
        nextButton.connect('clicked', () => this._mediaSource?.next());

        controls.add_child(previousButton);
        controls.add_child(playPauseButton);
        controls.add_child(nextButton);
        return controls;
    }

    /**
     * @param {'idle'|'media'|'notification'} state
     * @param {Clutter.Actor} [content] actor to show in the popup menu;
     *   ignored for 'idle'. The menu takes ownership and destroys it when
     *   replaced or cleared.
     */
    setState(state, content = null) {
        this._state = state;

        if (this._content) {
            this._content.destroy();
            this._content = null;
        }

        if (state === 'idle') {
            this._menu.close();
            return;
        }

        if (content) {
            this._content = content;
            this._menu.box.add_child(content);
        }
    }

    destroy() {
        this._menu.close();
        Main.panel.menuManager.removeMenu(this._menu);
        this._menu.destroy();
        this._button.destroy();

        this._menu = null;
        this._button = null;
        this._content = null;
        this._settings = null;
        this._mediaSource = null;
    }
}
