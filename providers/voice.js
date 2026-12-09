import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Priority} from '../core/activityQueue.js';
import {SignalTracker} from '../core/signals.js';

const ACTIVITY_ID = 'voice';
const SHORTCUT_KEY = 'voice-shortcut';
const DONE_SHOW_MS = 8000;
const ERROR_SHOW_MS = 5000;
const WORKING = new Set(['listening', 'transcribing', 'thinking', 'speaking']);
// Commands go as signals: writing to the stdin pipe makes GJS 1.80 warn about Gio.UnixOutputStream.
const SIGNALS = {toggle: 10 /* SIGUSR1 */, cancel: 12 /* SIGUSR2 */};

// Runs tools/voice-agent.js (recording, whisper, `claude -p`, Piper) as a child process and turns
// its JSON-lines states into island activities. The agent starts on the first shortcut press and
// keeps running so the Claude session can be resumed; it is killed on disable. No UI here.
export class VoiceProvider {
    constructor(queue, settings, toolPath) {
        this._queue = queue;
        this._settings = settings;
        this._toolPath = toolPath;
        this._proc = null;
        this._ready = false;
        this._pending = null;
        this._cancellable = null;
        this._startedUs = 0;
        this._keybound = false;
        this._signals = new SignalTracker();
        for (const key of ['enable-voice-agent', SHORTCUT_KEY])
            this._signals.connect(settings, `changed::${key}`, () => this._sync());
        // A new folder or voice setting applies from the next start.
        for (const key of ['voice-model-dir', 'voice-speak-replies'])
            this._signals.connect(settings, `changed::${key}`, () => this._stopAgent());
        this._sync();
    }

    get running() {
        return this._proc !== null;
    }

    _sync() {
        const on = this._settings.get_boolean('enable-voice-agent');
        if (this._keybound) {
            Main.wm.removeKeybinding(SHORTCUT_KEY);
            this._keybound = false;
        }
        if (!on) {
            this._stopAgent();
            return;
        }
        this._keybound = Main.wm.addKeybinding(SHORTCUT_KEY, this._settings, Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this.toggle()) !== Meta.KeyBindingAction.NONE;
    }

    // Start/stop talking. While the agent is working, the same key cancels it.
    toggle() {
        if (!this._settings.get_boolean('enable-voice-agent'))
            return;
        if (!this._proc && !this._startAgent())
            return;
        this._send('toggle');
    }

    cancel() {
        this._send('cancel');
    }

    _startAgent() {
        const gjs = GLib.find_program_in_path('gjs');
        if (!gjs) {
            this._showError('gjs not found');
            return false;
        }
        const argv = [gjs, '-m', this._toolPath];
        const dir = this._settings.get_string('voice-model-dir');
        if (dir)
            argv.push('--dir', dir);
        if (!this._settings.get_boolean('voice-speak-replies'))
            argv.push('--no-speak');
        let proc;
        try {
            proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
        } catch (e) {
            this._showError(`could not start the voice agent: ${e.message}`);
            return false;
        }
        // stdin stays an unused pipe: the agent exits when it closes, i.e. when the Shell dies.
        this._proc = proc;
        this._ready = false;
        this._cancellable = new Gio.Cancellable();
        const cancellable = this._cancellable;
        const stdout = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
        const readLine = () => stdout.read_line_async(GLib.PRIORITY_DEFAULT, cancellable, (s, res) => {
            let line = null;
            try {
                [line] = s.read_line_finish_utf8(res);
            } catch {
                return; // cancelled by _stopAgent
            }
            if (line === null)
                return; // EOF; wait_async below cleans up
            this._onLine(line);
            readLine();
        });
        readLine();
        proc.wait_async(cancellable, (p, res) => {
            try {
                p.wait_finish(res);
            } catch {
                return;
            }
            if (this._proc !== p)
                return;
            this._proc = null;
            this._cancellable = null;
            this._queue.remove(ACTIVITY_ID);
        });
        return true;
    }

    _stopAgent() {
        const proc = this._proc;
        if (!proc)
            return;
        this._proc = null;
        this._ready = false;
        this._pending = null;
        this._cancellable?.cancel();
        this._cancellable = null;
        proc.force_exit();
        this._queue.remove(ACTIVITY_ID);
    }

    // Until the agent says 'ready' its signal handlers aren't installed (SIGUSR1 would kill it),
    // so the first command waits.
    _send(cmd) {
        if (!this._proc)
            return;
        if (!this._ready) {
            this._pending = cmd;
            return;
        }
        this._proc.send_signal(SIGNALS[cmd]);
    }

    _onLine(line) {
        let msg;
        try {
            msg = JSON.parse(line);
        } catch {
            return;
        }
        const {state} = msg;
        if (state === 'ready') {
            this._ready = true;
            const cmd = this._pending;
            this._pending = null;
            if (cmd)
                this._send(cmd);
            return;
        }
        if (state === 'listening')
            this._startedUs = GLib.get_monotonic_time();
        if (WORKING.has(state)) {
            const prev = this._queue.all.find(a => a.id === ACTIVITY_ID)?.data ?? {};
            this._push({
                ...prev,
                state,
                startedUs: this._startedUs,
                // `thinking` arrives first with what was heard, then once per tool call.
                heard: msg.heard ?? (state === 'listening' ? null : prev.heard),
                tool: state === 'thinking' ? msg.tool ?? null : null,
                text: msg.text ?? null,
                lang: msg.lang ?? prev.lang ?? null,
            }, 0);
        } else if (state === 'done') {
            const prev = this._queue.all.find(a => a.id === ACTIVITY_ID)?.data ?? {};
            this._push({state, heard: prev.heard ?? null, text: msg.text || 'Done', denied: msg.denied ?? []}, DONE_SHOW_MS);
        } else if (state === 'error') {
            this._showError(msg.msg);
        } else if (state === 'idle') {
            this._queue.remove(ACTIVITY_ID);
        }
    }

    _showError(text) {
        this._push({state: 'error', text: text || 'Something went wrong'}, ERROR_SHOW_MS);
    }

    _push(data, timeoutMs) {
        this._queue.push({
            id: ACTIVITY_ID,
            source: 'voice',
            priority: Priority.VOICE,
            view: 'voice',
            data,
            timeoutMs,
            sticky: timeoutMs === 0,
        });
    }

    destroy() {
        this._signals.destroy();
        if (this._keybound)
            Main.wm.removeKeybinding(SHORTCUT_KEY);
        this._keybound = false;
        this._stopAgent();
        this._queue.remove(ACTIVITY_ID);
    }
}
