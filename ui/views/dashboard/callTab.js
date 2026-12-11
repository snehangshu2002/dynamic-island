// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
// Adapted for Dynamic Island: the window preview, its layout maths and the corner mask follow callPreview.js.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {SignalTracker} from '../../../core/signals.js';
import {label} from './widgets.js';
import {CallPreview} from './callPreview.js';
import {VERTICAL} from '../../../core/compat.js';

function formatDuration(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = String(sec % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

// The call going on: a live preview of its window, the app, how long it has run, mute and a way back.
// The tab only exists in the strip during a call (the dashboard enables it). The window's copy and
// the one-second clock both run only while the tab is on screen.
export class CallTab {
    constructor() {
        // Set by the owner: {toggleMute(), raise()}.
        this.handlers = {};
        this._signals = new SignalTracker();
        this._state = {active: false};
        this._tickId = 0;
        this._syncId = 0;
        this._destroyed = false;

        this.actor = new St.BoxLayout({style_class: 'di-dash-call', x_expand: true, y_expand: true});
        this._preview = new CallPreview();
        this._previewButton = new St.Button({
            style_class: 'di-dash-call-preview-button',
            child: this._preview.actor,
            can_focus: false,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Back to call',
        });
        this._previewButton.connect('clicked', () => this.handlers.raise?.());
        this.actor.add_child(this._previewButton);

        const side = new St.BoxLayout({style_class: 'di-dash-call-side', ...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const head = new St.BoxLayout({style_class: 'di-dash-call-head'});
        this._icon = new St.Icon({icon_size: 22, y_align: Clutter.ActorAlign.CENTER});
        this._name = label('', 'di-dash-call-name', {x_expand: true});
        this._name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        head.add_child(this._icon);
        head.add_child(this._name);
        side.add_child(head);
        this._duration = label('0:00', 'di-dash-call-duration');
        side.add_child(this._duration);

        const controls = new St.BoxLayout({style_class: 'di-dash-call-controls'});
        this._muteIcon = new St.Icon({icon_size: 16, y_align: Clutter.ActorAlign.CENTER});
        this._muteLabel = label('Mute', 'di-dash-call-btn-text');
        this._mute = this._button([this._muteIcon, this._muteLabel], () => this.handlers.toggleMute?.());
        const backIcon = new St.Icon({icon_name: 'go-next-symbolic', icon_size: 16, y_align: Clutter.ActorAlign.CENTER});
        this._back = this._button([backIcon, label('Back to call', 'di-dash-call-btn-text')], () => this.handlers.raise?.());
        controls.add_child(this._mute);
        controls.add_child(this._back);
        side.add_child(controls);
        this.actor.add_child(side);

        // Deferred: acting on an unmap in the middle of the island closing can abort Clutter on
        // GNOME 46 (see the shelf's mapped handling).
        this._signals.connect(this.actor, 'notify::mapped', () => this._scheduleSync());
    }

    _button(children, onClick) {
        const box = new St.BoxLayout({style_class: 'di-dash-call-btn-box'});
        children.forEach(c => box.add_child(c));
        const button = new St.Button({style_class: 'di-dash-call-btn', child: box, can_focus: false});
        button.connect('clicked', onClick);
        return button;
    }

    // state: the call provider's {active, appName, appIcon, startedAt, window, muted}.
    update(state) {
        if (this._destroyed)
            return;
        this._state = state;
        if (state.active) {
            this._icon.gicon = state.appIcon;
            if (!state.appIcon)
                this._icon.icon_name = 'call-start-symbolic';
            this._name.text = state.appName;
            this._muteIcon.icon_name = state.muted ? 'microphone-disabled-symbolic' : 'microphone-sensitivity-high-symbolic';
            this._muteLabel.text = state.muted ? 'Unmute' : 'Mute';
            if (state.muted)
                this._mute.add_style_pseudo_class('checked');
            else
                this._mute.remove_style_pseudo_class('checked');
        }
        this._syncLive();
    }

    _scheduleSync() {
        if (this._syncId || this._destroyed)
            return;
        this._syncId = this._signals.timeout(0, () => {
            this._syncId = 0;
            this._syncLive();
            return false;
        });
    }

    // The window's copy and the clock exist only while the call is on and the tab is mapped.
    _syncLive() {
        if (this._destroyed)
            return;
        const live = this._state.active && this.actor.mapped;
        this._preview.update(live ? this._state.window : null, this._state.appIcon);
        if (live && !this._tickId) {
            this._tickId = this._signals.timeout(1000, () => {
                this._tick();
                return true;
            });
        } else if (!live && this._tickId) {
            this._signals.removeTimeout(this._tickId);
            this._tickId = 0;
        }
        if (live)
            this._tick();
    }

    _tick() {
        const since = this._state.startedAt;
        // startedAt is GLib monotonic time in microseconds.
        this._duration.text = since ? formatDuration((GLib.get_monotonic_time() - since) / 1e6) : '0:00';
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        this._signals.destroy();
        this._preview.destroy();
        // The tab's actor is destroyed by the dashboard with the rest of its body.
    }
}
