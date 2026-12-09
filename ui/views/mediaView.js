import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {ArtTint} from './artTint.js';

const ART_SIZE = 64;
const FALLBACK_ICON = 'audio-x-generic-symbolic';
const PEEK_MS = 5000;
// Feeds of short videos change "track" every few seconds; peeking on each would never stop.
const MIN_TRACK_GAP_MS = 3000;

// Now-playing view. Talks only to the `actions` callbacks it is given, never to D-Bus.
// actions: {playPause(bus), next(bus), previous(bus), getPosition(bus, cb), nextPlayer(), relayout()}
export class MediaView {
    constructor(actions) {
        this.expandedSize = [380, 108];
        this.compactSize = [120, 32];

        this._actions = actions;
        this._data = null;
        this._artUrl = null;
        this._pollId = 0;
        this._destroyed = false;
        this._peekId = 0;
        this._lastTrackChange = 0;
        this._tint = new ArtTint();
        this._tintColor = null;

        this._buildCompact();
        this._buildExpanded();
    }

    // Media is ambient: it sits compact in the pill and opens on click, except for a short
    // peek when a new track starts.
    get autoExpand() {
        return this._peekId !== 0;
    }

    _buildCompact() {
        this.compactActor = new St.BoxLayout({style_class: 'di-media-compact', x_expand: true});
        this._compactArt = new St.Icon({
            style_class: 'di-media-compact-art',
            icon_size: 20,
            icon_name: FALLBACK_ICON,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._compactStatus = new St.Icon({
            style_class: 'di-media-compact-status',
            icon_size: 14,
            x_expand: true,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.compactActor.add_child(this._compactArt);
        this.compactActor.add_child(this._compactStatus);
    }

    _buildExpanded() {
        this.actor = new St.BoxLayout({style_class: 'di-media', x_expand: true});
        this._art = new St.Icon({
            style_class: 'di-media-art',
            icon_size: ART_SIZE,
            icon_name: FALLBACK_ICON,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.add_child(this._art);

        const info = new St.BoxLayout({
            style_class: 'di-media-info',
            vertical: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.add_child(info);

        const header = new St.BoxLayout();
        this._title = new St.Label({style_class: 'di-media-title', x_expand: true});
        this._playerButton = new St.Button({style_class: 'di-media-player', visible: false});
        this._playerButton.connect('clicked', () => this._actions.nextPlayer());
        header.add_child(this._title);
        header.add_child(this._playerButton);
        info.add_child(header);

        this._artist = new St.Label({style_class: 'di-media-artist'});
        info.add_child(this._artist);

        this._bar = new St.Widget({
            style_class: 'di-media-progress',
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
        });
        // Scaling a full-width fill avoids recomputing pixel widths on every allocation.
        this._fill = new St.Widget({style_class: 'di-media-progress-fill', x_expand: true, y_expand: true});
        this._fill.set_pivot_point(0, 0.5);
        this._fill.scale_x = 0;
        this._bar.add_child(this._fill);
        info.add_child(this._bar);

        const controls = new St.BoxLayout({style_class: 'di-media-controls', x_align: Clutter.ActorAlign.CENTER});
        this._prevButton = this._makeButton('media-skip-backward-symbolic', bus => this._actions.previous(bus));
        this._playButton = this._makeButton('media-playback-start-symbolic', bus => this._actions.playPause(bus));
        this._nextButton = this._makeButton('media-skip-forward-symbolic', bus => this._actions.next(bus));
        [this._prevButton, this._playButton, this._nextButton].forEach(b => controls.add_child(b));
        info.add_child(controls);
    }

    _makeButton(iconName, action) {
        const button = new St.Button({
            style_class: 'di-media-button',
            child: new St.Icon({icon_name: iconName, icon_size: 16}),
        });
        button.connect('clicked', () => {
            if (this._data)
                action(this._data.busName);
        });
        return button;
    }

    update(data) {
        const firstUpdate = this._data === null;
        const trackChanged = this._data?.title !== data.title || this._data?.busName !== data.busName;
        this._data = data;
        const playing = data.status === 'Playing';

        this._title.text = data.title || data.identity;
        this._artist.text = data.artist;
        this._playerButton.label = data.identity;
        this._playerButton.visible = data.playerCount > 1;

        const playIcon = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._playButton.child.icon_name = playIcon;
        this._compactStatus.icon_name = playIcon;
        this._playButton.reactive = playing ? data.canPause : data.canPlay;
        this._prevButton.reactive = data.canGoPrevious;
        this._nextButton.reactive = data.canGoNext;

        this._bar.visible = data.lengthUs > 0;
        if (trackChanged)
            this._fill.scale_x = 0;

        if (data.artUrl !== this._artUrl) {
            this._artUrl = data.artUrl;
            const gicon = data.artUrl
                ? new Gio.FileIcon({file: Gio.File.new_for_uri(data.artUrl)})
                : null;
            for (const icon of [this._art, this._compactArt]) {
                icon.gicon = gicon;
                if (!gicon)
                    icon.icon_name = FALLBACK_ICON;
            }
            // Clear first so a slow load never leaves the previous cover's colour behind.
            this._applyTint(null);
            this._tint.load(data.artUrl, color => this._applyTint(color));
        }
        if (this._pollId)
            this._refreshPosition();

        // The first update is the player already playing when the extension starts (login,
        // unlock), not a new track, so it doesn't peek. It also starts the rapid-change window,
        // because the provider may hop to another running player while it settles.
        if (firstUpdate)
            this._lastTrackChange = GLib.get_monotonic_time() / 1000;
        else if (trackChanged)
            this._onTrackChanged(playing && data.title !== '');
    }

    _onTrackChanged(canPeek) {
        const now = GLib.get_monotonic_time() / 1000;
        const rapid = now - this._lastTrackChange < MIN_TRACK_GAP_MS;
        this._lastTrackChange = now;
        if (rapid || !canPeek) {
            this._stopPeek();
            return;
        }
        if (this._peekId)
            GLib.source_remove(this._peekId);
        this._peekId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PEEK_MS, () => {
            this._peekId = 0;
            this._actions.relayout?.();
            return GLib.SOURCE_REMOVE;
        });
        this._actions.relayout?.();
    }

    _stopPeek() {
        if (!this._peekId)
            return;
        GLib.source_remove(this._peekId);
        this._peekId = 0;
        this._actions.relayout?.();
    }

    _applyTint(color) {
        this._tintColor = color;
        this._actions.relayout?.();
    }

    // Album colour for the island's glow while something plays; the default glow colour
    // when the cover can't be read (remote art is never fetched).
    get glow() {
        if (this._data?.status !== 'Playing')
            return null;
        return this._tintColor ?? true;
    }

    // Position is only polled while the details are on screen.
    setExpanded(expanded) {
        if (expanded && !this._pollId) {
            this._pollId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                this._refreshPosition();
                return GLib.SOURCE_CONTINUE;
            });
            this._refreshPosition();
        } else if (!expanded && this._pollId) {
            GLib.source_remove(this._pollId);
            this._pollId = 0;
        }
    }

    _refreshPosition() {
        const data = this._data;
        if (!data || data.lengthUs <= 0)
            return;
        this._actions.getPosition(data.busName, us => {
            if (this._destroyed || us === null || this._data?.busName !== data.busName)
                return;
            this._fill.scale_x = Math.min(1, Math.max(0, us / data.lengthUs));
        });
    }

    destroy() {
        this._destroyed = true;
        this._tint.cancel();
        if (this._peekId) {
            GLib.source_remove(this._peekId);
            this._peekId = 0;
        }
        this.setExpanded(false);
        this.actor.destroy();
        this.compactActor.destroy();
    }
}
