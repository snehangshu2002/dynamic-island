import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from './signals.js';
import {Priority} from './activityQueue.js';
import {rebindKey} from './keybinding.js';
import {WindowWatcher} from './windowWatcher.js';
import {AiChatProvider, POPUP_APP_ID} from '../providers/aiChat.js';
import {CalendarAlarm} from '../providers/calendarAlarm.js';
import {CalendarEvents} from '../providers/calendarEvents.js';
import {ClipboardHistoryProvider} from '../providers/clipboardHistory.js';
import {NotesProvider} from '../providers/notes.js';
import {TodoProvider} from '../providers/todo.js';
import {WeatherProvider} from '../providers/weather.js';
import {WorldClocks} from '../providers/worldClocks.js';
import {CallBridge} from './callBridge.js';

const POPUP_GAP = 10;
const SHORTCUT_KEY = 'ai-shortcut';
const CLIP_SHORTCUT_KEY = 'clipboard-shortcut';

// Glue for the dashboard extras (mascot, AI chat, clipboard history, scratchpad, weather,
// dashboard size), kept out of extension.js. Providers stay UI-free and the dashboard view
// stays pure UI; this owns their lifetimes, the Super+I keybinding and the AI popup window placement.
//
// host: {settings, queue, path, getDashboard(), getIslandBottom(), openDashboard(tab),
//        closeIsland(), isDashboardOpenOn(tab), relayout()}
export class DashboardExtras {
    constructor(host) {
        this._host = host;
        this._settings = host.settings;
        this._signals = new SignalTracker();
        this._popup = new WindowWatcher(win => this._isPopup(win), win => this._placePopup(win));
        this._clips = null;
        this._notes = null;
        this._calendar = null;
        this._worldClocks = null;
        this._alarm = null;
        this._todo = null;
        this._lastOtp = null;
        this._seenFinished = new Set();
        this._keybound = false;
        this._clipKeybound = false;

        // Callbacks the dashboard view calls; the extension merges them into its own actions.
        this.actions = {
            openAi: () => this.toggleAi(),
            askAi: (prompt, backend) => this._ai?.ask(prompt, backend, (err, text) => this._view?.setAiReply(err, text)),
            cancelAi: () => this._ai?.cancel(),
            openAiWeb: service => this._openPopup(service),
            setAiBackend: id => this._settings?.set_string('ai-backend', id),
            copyText: text => text && St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text),
            copyClip: id => this._clips?.copy(id),
            removeClip: id => this._clips?.remove(id),
            clearClips: () => this._clips?.clear(),
            setNotes: text => this._notes?.setText(text),
            addTodo: text => this._todo?.add(text) ?? 0,
            renameTodo: (id, text) => this._todo?.rename(id, text),
            completeTodo: id => this._todo?.setDone(id, true),
            removeTodo: id => this._todo?.remove(id),
        };

        this._ai = new AiChatProvider(this._settings, `${host.path}/tools/ai-popup.js`);
        this._weather = new WeatherProvider(this._settings, data => this._view?.setWeather(data));

        const s = this._settings;
        for (const key of ['mascot-enabled', 'mascot-shape', 'mascot-color', 'mascot-layout'])
            this._signals.connect(s, `changed::${key}`, () => this._syncMascot());
        for (const key of ['dashboard-width', 'dashboard-height'])
            this._signals.connect(s, `changed::${key}`, () => this._syncSize());
        this._signals.connect(s, 'changed::enable-ai-chat', () => this._syncAi());
        this._signals.connect(s, 'changed::ai-backend', () => this._syncAi());
        this._signals.connect(s, `changed::${SHORTCUT_KEY}`, () => this._syncKeybinding());
        this._signals.connect(s, 'changed::enable-clipboard-history', () => this._syncClipboard());
        this._signals.connect(s, `changed::${CLIP_SHORTCUT_KEY}`, () => this._syncClipKeybinding());
        this._signals.connect(s, 'changed::enable-notes', () => this._syncNotes());
        this._signals.connect(s, 'changed::enable-reminders', () => this._syncReminders());
        this._signals.connect(host.queue, 'changed', () => this._onQueueChanged());
        this._signals.connect(global.display, 'window-created', (_d, win) => this._onWindowCreated(win));

        this._syncMascot();
        this._syncSize();
        this._syncAi();
        this._syncClipboard();
        this._syncNotes();
        this._startCalendar();
        this._syncReminders();
        this._call = new CallBridge(host);
    }

    get _view() {
        return this._host?.getDashboard();
    }

    // Super+I and a click on the mascot: the web popup, or the AI tab inside the island.
    toggleAi() {
        if (!this._settings?.get_boolean('enable-ai-chat'))
            return;
        if (this._settings.get_string('ai-backend') === 'web') {
            if (this._ai.popupRunning)
                this._ai.stopPopup();
            else
                this._openPopup(null);
            return;
        }
        if (this._host.isDashboardOpenOn('ai'))
            this._host.closeIsland();
        else
            this._host.openDashboard('ai');
    }

    _openPopup(service) {
        // The island's modal grab would swallow clicks meant for the popup window.
        this._host.closeIsland();
        this._ai.stopPopup();
        this._ai.startPopup(service);
    }

    // OtpView copied a code: remember it (memory only) so the clipboard history skips it.
    noteOtpCopied(code) {
        this._lastOtp = code;
        this._clips?.forget(code);
        this._view.mascot.bounce();
    }

    _isOtp(text) {
        const t = text.trim();
        if (t === this._lastOtp)
            return true;
        return this._host.queue.get('otp')?.data?.code === t;
    }

    _onQueueChanged() {
        const mascot = this._view.mascot;
        const queue = this._host.queue;
        mascot.setBobbing(queue.get('media')?.data?.status === 'Playing');
        const finished = queue.all.filter(a => a.priority === Priority.TASK_FINISHED).map(a => a.id);
        if (finished.some(id => !this._seenFinished.has(id)))
            mascot.bounce();
        this._seenFinished = new Set(finished);
    }

    _syncMascot() {
        const s = this._settings;
        const changed = this._view.configureMascot({
            enabled: s.get_boolean('mascot-enabled'),
            shape: s.get_string('mascot-shape'),
            color: s.get_string('mascot-color'),
            layout: s.get_string('mascot-layout'),
        });
        if (changed)
            this._host.relayout();
    }

    _syncSize() {
        const changed = this._view.setExpandedSize(
            this._settings.get_int('dashboard-width'), this._settings.get_int('dashboard-height'));
        if (changed)
            this._host.relayout();
    }

    _syncAi() {
        const on = this._settings.get_boolean('enable-ai-chat');
        this._view.setTabEnabled('ai', on);
        if (!on)
            this._ai.stopPopup();
        const backend = this._settings.get_string('ai-backend');
        const d = this._ai.detect();
        let hint = '';
        if (backend === 'cli')
            hint = d.gemini ? 'gemini CLI' : d.ollama ? `ollama · ${this._settings.get_string('ai-ollama-model')}` : 'no gemini/ollama found';
        else if (backend === 'api')
            hint = d.geminiKey ? 'Gemini API' : d.openaiKey ? 'OpenAI API' : 'no API key set';
        else
            hint = 'signs in once, stays signed in';
        this._view.setAiBackend(backend, hint);
        this._syncKeybinding();
    }

    _syncKeybinding() {
        const enabled = this._settings.get_boolean('enable-ai-chat');
        this._keybound = rebindKey(this._keybound, SHORTCUT_KEY, this._settings, enabled, () => this.toggleAi());
        if (enabled && !this._keybound)
            console.warn('notchbar: could not bind the AI shortcut (already taken?)');
    }

    _syncClipboard() {
        const on = this._settings.get_boolean('enable-clipboard-history');
        this._view.setTabEnabled('clipboard', on);
        if (on && !this._clips) {
            this._clips = new ClipboardHistoryProvider({
                onUpdate: items => this._view?.setClipboard(items),
                isExcluded: text => this._isOtp(text),
            });
        } else if (!on && this._clips) {
            this._clips.destroy();
            this._clips = null;
            this._view.setClipboard([]);
        }
        this._syncClipKeybinding();
    }

    // Win+V (by default) opens the island's Clipboard tab, or closes it when it's showing.
    toggleClipboard() {
        if (!this._settings.get_boolean('enable-clipboard-history'))
            return;
        if (this._host.isDashboardOpenOn('clipboard'))
            this._host.closeIsland();
        else
            this._host.openDashboard('clipboard');
    }

    _syncClipKeybinding() {
        const enabled = this._settings.get_boolean('enable-clipboard-history');
        this._clipKeybound = rebindKey(this._clipKeybound, CLIP_SHORTCUT_KEY, this._settings, enabled,
            () => this.toggleClipboard());
        if (enabled && !this._clipKeybound)
            console.warn('notchbar: could not bind the clipboard shortcut (already taken?)');
    }

    _syncNotes() {
        const on = this._settings.get_boolean('enable-notes');
        this._view.setTabEnabled('notes', on);
        if (on && !this._notes)
            this._notes = new NotesProvider({onLoaded: text => this._view?.setNotes(text)});
        else if (!on && this._notes) {
            this._notes.destroy();
            this._notes = null;
        }
    }

    // Events (own file, plus desktop calendars when enabled), world clocks and the alert before
    // a timed event. The dashboard's Calendar tab renders them; it never reads the providers' sources.
    _startCalendar() {
        this._calendar = new CalendarEvents(this._settings);
        this._worldClocks = new WorldClocks();
        this._alarm = new CalendarAlarm(this._host.queue, this._settings, this._calendar);
        this._view.setCalendarModel({calendar: this._calendar, worldClocks: this._worldClocks});
    }

    _syncReminders() {
        const on = this._settings.get_boolean('enable-reminders');
        this._view.setTabEnabled('reminders', on);
        if (on && !this._todo)
            this._todo = new TodoProvider({onChanged: items => this._view?.setTodos(items)});
        else if (!on && this._todo) {
            this._todo.destroy();
            this._todo = null;
            this._view.setTodos([]);
        }
    }

    _isPopup(win) {
        if (!this._ai.popupRunning)
            return false;
        return win.get_gtk_application_id() === POPUP_APP_ID ||
            (this._ai.popupPid > 0 && win.get_pid() === this._ai.popupPid);
    }

    _onWindowCreated(win) {
        if (this._ai.popupRunning)
            this._popup.watch(win);
    }

    _placePopup(win) {
        const mon = Main.layoutManager.primaryMonitor;
        if (!mon)
            return;
        const frame = win.get_frame_rect();
        const x = Math.round(mon.x + (mon.width - frame.width) / 2);
        const y = Math.round((this._host.getIslandBottom() ?? mon.y) + POPUP_GAP);
        win.move_frame(true, x, y);
    }

    destroy() {
        this._keybound = rebindKey(this._keybound, SHORTCUT_KEY, this._settings, false);
        this._clipKeybound = rebindKey(this._clipKeybound, CLIP_SHORTCUT_KEY, this._settings, false);
        this._popup.destroy();
        this._signals.destroy();
        this._ai.destroy();
        this._ai = null;
        this._weather.destroy();
        this._call.destroy();
        this._clips?.destroy();
        this._clips = null;
        this._notes?.destroy();
        this._notes = null;
        // The view outlives this object (extension.js destroys it later), so let go of the model first.
        this._view.setCalendarModel(null);
        this._alarm.destroy();
        this._worldClocks.destroy();
        this._calendar.destroy();
        this._todo?.destroy();
        this._todo = null;
        this._lastOtp = null;
        this._host = null;
        this._settings = null;
    }
}
