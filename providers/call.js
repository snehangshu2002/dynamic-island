// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
// Adapted for Dynamic Island: a leaner detection (no pactl owner lookup, no tab-move tracking).

// A call in any app (WhatsApp, Telegram, Zoom, Meet in a browser...): a call app, or a browser on a call's
// page, holding the microphone. Event driven (the mixer's stream signals), no polling, no UI. Emits plain
// state {active, appName, appIcon, startedAt, window, muted}; startedAt is GLib monotonic time in microseconds.

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

import {SignalTracker} from '../core/signals.js';
import {BROWSERS, callWindowIndex, isCallApp, isEngineName, serviceOf, webCallShown} from './callServices.js';

// Sites open the microphone briefly to ask for permission; only a longer hold counts as a call.
const START_DELAY_MS = 2000;
// A browser holding the microphone may not show its call's title yet: looked at again this often.
const RECHECK_MS = 3000;
// Apps reopen the microphone to switch devices, so a call outlasts it closing this long.
const END_DELAY_MS = 4000;
// Streams of volume meters and of recorders: they record, they don't call.
const IGNORED_APPS = ['org.gnome.volumecontrol', 'org.pulseaudio.pavucontrol', 'org.gnome.settings', 'gnome-shell'];
const RECORDERS = ['obs', 'audacity', 'tenacity', 'recorder', 'kooha', 'kdenlive', 'ardour'];
// The icon Gvc gives a stream that names none.
const DEFAULT_STREAM_ICON = 'audio-input-microphone';

// The lower-case names a stream goes by: its app's id, name and icon.
function streamKeys(stream) {
    const iconName = stream.get_icon_name();
    return [stream.get_application_id(), stream.get_name(), iconName === DEFAULT_STREAM_ICON ? null : iconName]
        .filter(Boolean)
        .map(key => key.toLowerCase().replace(/\.desktop$/, ''));
}

// Whether `app` is the one a stream with `keys` comes from ("Google Chrome", "firefox_firefox"...).
function appMatches(app, keys) {
    const executable = app.get_app_info()?.get_executable();
    const names = [app.get_id()?.replace(/\.desktop$/, ''), app.get_name(), executable && GLib.path_get_basename(executable)]
        .filter(Boolean)
        .map(name => name.toLowerCase());
    return keys.some(key => names.some(name =>
        key === name || (name.length >= 4 && key.includes(name)) || (key.length >= 4 && name.includes(key))));
}

export class CallProvider {
    // onChange(state) runs whenever the call, its window or the mute changes.
    constructor(onChange) {
        this._onChange = onChange;
        this._signals = new SignalTracker();
        this._mixer = getMixerControl();
        this._appSystem = Shell.AppSystem.get_default();
        this._active = false;
        this._since = 0;
        this._app = null;
        this._window = null;
        this._windowIds = [];
        this._stream = null;
        this._source = null;
        this._sourceId = 0;
        this._timers = {start: 0, end: 0};
        // Each recording seen, by stream index: when, and the window then in front (a web call is the tab
        // that was in front as the microphone opened).
        this._holders = new Map();
        this._lastKey = '';

        for (const signal of ['stream-added', 'stream-removed'])
            this._signals.connect(this._mixer, signal, () => this._sync());
        for (const signal of ['default-source-changed', 'state-changed'])
            this._signals.connect(this._mixer, signal, () => this._watchSource());
        this._watchSource();
        this._sync();
    }

    get state() {
        const app = this._app;
        return {
            active: this._active,
            appName: this._name(),
            appIcon: app?.get_icon() ?? null,
            startedAt: this._since,
            window: this._window,
            muted: this._source?.is_muted ?? false,
        };
    }

    // Mutes the default microphone (every app's): Gvc can't mute a single source-output stream.
    toggleMuted() {
        this._source?.change_is_muted(!(this._source.is_muted ?? false));
    }

    // Brings the call's window, or else its app, to the front.
    raise() {
        if (this._window)
            Main.activateWindow(this._window);
        else
            this._app?.activate();
    }

    _name() {
        if (!this._active)
            return '';
        const windowService = this._window ? serviceOf(this._window.get_title()) : null;
        const isBrowser = BROWSERS.test(this._app?.get_id() ?? '');
        return (isBrowser ? windowService : null) ?? this._app?.get_name() ?? windowService ?? 'Call';
    }

    _emit() {
        // Skip repeats: window titles and stream events can fire without changing anything shown.
        const state = this.state;
        const key = [state.active, state.appName, state.startedAt, state.muted, state.window?.get_stable_sequence()].join('|');
        if (key === this._lastKey)
            return;
        this._lastKey = key;
        this._onChange?.(state);
    }

    // The recordings a call could be on: not a meter's, a recorder's or the shell's own.
    _candidates() {
        return this._mixer.get_source_outputs().filter(stream => {
            const keys = streamKeys(stream);
            return !keys.some(key => IGNORED_APPS.includes(key) || RECORDERS.some(rec => key.includes(rec)));
        });
    }

    _held(stream) {
        const index = stream.get_index();
        let holder = this._holders.get(index);
        if (!holder) {
            holder = {since: GLib.get_monotonic_time(), heldIn: global.display.focus_window};
            this._holders.set(index, holder);
        }
        return holder;
    }

    // Starts a call once a call's recording is held long enough, ends it a while after it is let go.
    _sync() {
        const streams = this._candidates();
        for (const index of [...this._holders.keys()]) {
            if (!streams.some(stream => stream.get_index() === index))
                this._holders.delete(index);
        }
        streams.forEach(stream => this._held(stream));
        if (this._active) {
            const stream = streams.find(s => s === this._stream) ?? streams.find(s => this._isCall(s) === true);
            if (stream) {
                this._stream = stream;
                this._cancel('end');
                this._identify(stream);
            } else if (!this._timers.end) {
                this._later('end', END_DELAY_MS, () => this._end());
            }
            return;
        }
        if (!streams.length)
            this._cancel('start');
        else if (!this._timers.start)
            this._later('start', START_DELAY_MS, () => this._begin());
    }

    _begin() {
        const verdicts = this._candidates().map(stream => [stream, this._isCall(stream)]);
        const found = verdicts.find(([, verdict]) => verdict === true)?.[0];
        if (!found) {
            // A browser's call page may only name itself a moment later.
            if (verdicts.some(([, verdict]) => verdict === null))
                this._later('start', RECHECK_MS, () => this._begin());
            return;
        }
        this._stream = found;
        this._active = true;
        this._since = this._held(found).since;
        this._identify(found);
        this._emit();
    }

    // true: a call's stream; null: a browser's, no call page seen yet; false: anything else.
    _isCall(stream) {
        const keys = streamKeys(stream);
        if (isEngineName(stream.get_name()))
            return true;
        const apps = this._appSystem.get_running().filter(app => appMatches(app, keys));
        if (apps.some(app => isCallApp(app.get_name(), app.get_id())) || keys.some(key => isCallApp(key)))
            return true;
        const family = [...apps.flatMap(app => [app.get_id(), app.get_name()]), ...keys]
            .map(name => (name ?? '').match(BROWSERS)?.[0]).find(Boolean);
        if (!family)
            return false;
        // Only the stream's own browser counts (a Meet tab in Firefox is no call in Chrome). A tab in
        // front as the microphone opened, not since: switching to WhatsApp Web mid-dictation is no call.
        const heldIn = this._held(stream).heldIn;
        const windows = this._browserWindows(family);
        return webCallShown(windows.map(w => ({title: w.get_title(), focused: w === heldIn}))) ? true : null;
    }

    _browserWindows(family) {
        return global.display.list_all_windows().filter(window =>
            window.get_window_type() === Meta.WindowType.NORMAL && !window.is_skip_taskbar() &&
            (window.get_wm_class() ?? '').toLowerCase().includes(family.toLowerCase()));
    }

    // Finds the app and window of `stream`.
    _identify(stream) {
        const keys = streamKeys(stream);
        const running = this._appSystem.get_running();
        let app = running.find(candidate => isCallApp(candidate.get_name(), candidate.get_id()) && appMatches(candidate, keys)) ??
            running.find(candidate => appMatches(candidate, keys)) ?? null;
        if (!app && isEngineName(stream.get_name())) {
            // A voice engine names no app: the one call app running (Discord), if only one.
            const calls = running.filter(a => !BROWSERS.test(a.get_id() ?? '') && serviceOf(a.get_name()));
            app = calls.length === 1 ? calls[0] : null;
        }
        this._app = app;
        // The call keeps its window; switching tabs moves nothing.
        if (!this._window)
            this._setWindow(this._chooseWindow(app, stream));
        this._emit();
    }

    _chooseWindow(app, stream, leaving = null) {
        const usable = w => w !== leaving && w.get_window_type() === Meta.WindowType.NORMAL && !w.is_skip_taskbar();
        const appWindows = app ? app.get_windows().filter(usable) : [];
        const family = appWindows.map(w => (w.get_wm_class() ?? '').match(BROWSERS)?.[0]).find(Boolean) ??
            streamKeys(stream).map(key => key.match(BROWSERS)?.[0]).find(Boolean);
        // A browser's web app may run in a window the shell files under another app, of the same browser.
        const candidates = [...new Set([...appWindows,
            ...(family ? this._browserWindows(family).filter(usable) : [])])];
        const named = candidates[callWindowIndex(candidates.map(w => ({title: w.get_title(), focused: w.has_focus()})))];
        if (named)
            return named;
        // Without a known app only a browser's call tab will do (not an editor showing "signal.rs").
        return appWindows.find(w => w.has_focus()) ?? appWindows[0] ?? null;
    }

    // Follows the call's window: closed or retitled.
    _setWindow(window) {
        if (window === this._window)
            return;
        this._windowIds.forEach(id => this._window.disconnect(id));
        this._windowIds = [];
        this._window = window;
        if (!window)
            return;
        this._windowIds = [
            // Closed: another window of the call's app takes over, if any.
            window.connect('unmanaged', () => {
                this._windowIds = [];
                this._window = null;
                if (this._active && this._stream)
                    this._setWindow(this._chooseWindow(this._app, this._stream, window));
                this._emit();
            }),
            window.connect('notify::title', () => this._emit()),
        ];
    }

    _end() {
        this._active = false;
        this._since = 0;
        this._app = null;
        this._stream = null;
        this._setWindow(null);
        this._emit();
    }

    // Moves the mute listener to the current default microphone.
    _watchSource() {
        if (this._source && this._sourceId)
            this._source.disconnect(this._sourceId);
        this._sourceId = 0;
        this._source = this._mixer.get_default_source();
        if (this._source)
            this._sourceId = this._source.connect('notify::is-muted', () => this._emit());
        this._emit();
    }

    _later(name, ms, callback) {
        this._cancel(name);
        this._timers[name] = this._signals.timeout(ms, () => {
            this._timers[name] = 0;
            callback();
            return false;
        });
    }

    _cancel(name) {
        if (this._timers[name]) {
            this._signals.removeTimeout(this._timers[name]);
            this._timers[name] = 0;
        }
    }

    destroy() {
        this._onChange = null;
        this._setWindow(null);
        if (this._source && this._sourceId)
            this._source.disconnect(this._sourceId);
        this._source = null;
        this._signals.destroy();
        this._holders.clear();
        this._app = null;
        this._stream = null;
    }
}
