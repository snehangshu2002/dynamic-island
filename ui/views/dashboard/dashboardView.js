import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {SignalTracker} from '../../../core/signals.js';
import {ScrollStepper} from '../../../core/scrollStepper.js';
import {CalendarTab} from './calendarTab.js';
import {SystemTab} from './systemTab.js';
import {NotificationsTab} from './notificationsTab.js';
import {TimerTab} from './timerTab.js';
import {ShelfView} from '../shelfView.js';
import {AiTab} from './aiTab.js';
import {ClipboardTab} from './clipboardTab.js';
import {NotesTab} from './notesTab.js';
import {CallTab} from './callTab.js'; // call tab
import {CompactPill} from './compactPill.js';
import {label} from './widgets.js';

const TABS = ['calendar', 'system', 'notifications', 'timer', 'shelf', 'ai', 'clipboard', 'notes', 'call' /* call tab */];
const TAB_TITLES = {
    calendar: 'Calendar',
    system: 'System',
    notifications: 'Notifications',
    timer: 'Timer',
    shelf: 'Shelf',
    ai: 'AI',
    clipboard: 'Clipboard',
    notes: 'Notes',
    call: 'Call', // call tab
};
// Opt-in tabs start hidden until the owner enables them.
const OPTIONAL_TABS = new Set(['shelf', 'ai', 'clipboard', 'notes', 'call' /* call tab */]);

// Idle pill (mascot, time, CPU, RAM) and the tabbed dashboard it opens into. Talks only to
// the `actions` callbacks, never to D-Bus or the filesystem.
// actions: {setDetail(on), activate(id), dismiss(id), clearAll(), setDnd(on), openAi(),
//   askAi(prompt, backend), openAiWeb(service), setAiBackend(id), copyText(text),
//   copyClip(id), removeClip(id), clearClips(), setNotes(text), timer actions...}
export class DashboardView {
    constructor(actions) {
        this.autoExpand = false;
        // Opened dashboards close by clicking outside the island, not on their background.
        this.stayOpenOnClick = true;
        this.expandedSize = [560, 330];

        this._actions = actions;
        this._signals = new SignalTracker();
        this._tab = 'calendar';
        this._expanded = false;
        this._active = true;
        this._detail = false;
        this._destroyed = false;

        this._buildCompact();
        this._buildExpanded();
        this._showTab('calendar');
    }

    _buildCompact() {
        this._compact = new CompactPill({onMascotClick: () => this._actions.openAi?.()});
        this.compactActor = this._compact.actor;
        this.compactSize = this._compact.size;
    }

    get mascot() {
        return this._compact.mascot;
    }

    // Returns true when the compact size changed, so the owner can relayout the island.
    configureMascot(cfg) {
        this._compact.configure(cfg);
        const [w, h] = this._compact.size;
        const changed = w !== this.compactSize[0] || h !== this.compactSize[1];
        this.compactSize = [w, h];
        return changed;
    }

    _buildExpanded() {
        // Reactive so scrolls over the dashboard's background target it (and reach the
        // captured handler below) instead of the island; clicks still bubble to the island.
        this.actor = new St.BoxLayout({style_class: 'di-dash', vertical: true, x_expand: true, y_expand: true, reactive: true});

        this._tabBar = new St.BoxLayout({style_class: 'di-dash-tabs', reactive: true, x_align: Clutter.ActorAlign.CENTER});
        this._tabButtons = {};
        for (const id of TABS) {
            const button = new St.Button({style_class: 'di-dash-tab', can_focus: false});
            button.connect('clicked', () => this._showTab(id));
            this._tabBar.add_child(button);
            this._tabButtons[id] = button;
            if (id === 'notifications')
                this._badge = this._buildBadgedLabel(button, TAB_TITLES[id]);
            else if (id === 'shelf')
                this._shelfBadge = this._buildBadgedLabel(button, TAB_TITLES[id]);
            else
                button.label = TAB_TITLES[id];
        }
        this.actor.add_child(this._tabBar);
        // Captured, so a sideways swipe over a scrolling list (which would eat it) still
        // switches tabs; vertical swipes there keep scrolling the list.
        this._scrollStepper = new ScrollStepper();
        this._signals.connect(this.actor, 'captured-event', (_a, event) =>
            event.type() === Clutter.EventType.SCROLL
                ? this._onScroll(event, global.stage.get_event_actor(event)) : Clutter.EVENT_PROPAGATE);

        this._calendar = new CalendarTab();
        this._system = new SystemTab();
        this._notifications = new NotificationsTab(this._actions);
        this._timer = new TimerTab(this._actions);
        this._shelf = new ShelfView({onCountChanged: c => this._syncShelfBadge(c)});
        this._ai = new AiTab(this._actions);
        this._clipboard = new ClipboardTab(this._actions);
        this._notes = new NotesTab(this._actions);
        this._call = new CallTab(); // call tab
        this._tabs = {
            calendar: this._calendar,
            system: this._system,
            notifications: this._notifications,
            timer: this._timer,
            shelf: this._shelf,
            ai: this._ai,
            clipboard: this._clipboard,
            notes: this._notes,
            call: this._call, // call tab
        };
        for (const id of OPTIONAL_TABS)
            this._tabButtons[id].visible = false;
        this._body = new St.Widget({
            style_class: 'di-dash-body',
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            y_expand: true,
        });
        for (const id of TABS)
            this._body.add_child(this._tabs[id].actor);
        this.actor.add_child(this._body);

        // The row (with its divider) is hidden while empty so a quiet top bar doesn't waste
        // space; the integration step reparents indicators in and out of trayBox, and the row
        // appears with the first one.
        this.trayBox = new St.BoxLayout({style_class: 'di-dash-tray', x_expand: true, x_align: Clutter.ActorAlign.CENTER});
        this._trayRow = new St.BoxLayout({style_class: 'di-dash-tray-row', x_expand: true, visible: false});
        this._trayRow.add_child(this.trayBox);
        // Counts only shown indicators: an owner may hide its icon (Search Light's panel icon
        // switch) while it sits here, and an all-hidden row would still take up space.
        this._trayVisIds = new Map();
        const sync = () => (this._trayRow.visible = this.trayBox.get_children().some(c => c.visible));
        this._signals.connect(this.trayBox, 'child-added', (_b, child) => {
            if (!this._trayVisIds.has(child))
                this._trayVisIds.set(child, child.connect('notify::visible', sync));
            sync();
        });
        this._signals.connect(this.trayBox, 'child-removed', (_b, child) => {
            const id = this._trayVisIds.get(child);
            if (id)
                child.disconnect(id);
            this._trayVisIds.delete(child);
            sync();
        });
        this.actor.add_child(this._trayRow);
    }

    _buildBadgedLabel(button, title) {
        const box = new St.BoxLayout({style_class: 'di-dash-tab-box'});
        box.add_child(label(title, 'di-dash-tab-text'));
        const badge = label('0', 'di-dash-badge');
        badge.visible = false;
        box.add_child(badge);
        button.child = box;
        return badge;
    }

    _syncShelfBadge(count) {
        if (!this._shelfBadge)
            return;
        this._shelfBadge.text = count > 99 ? '99+' : String(count);
        this._shelfBadge.visible = count > 0;
    }

    get shelf() {
        return this._shelf;
    }

    setShelfPassthrough(on, {allReactiveOff = false} = {}) {
        if (this._destroyed)
            return;
        this.actor.reactive = !on;
        if (this._tabBar)
            this._tabBar.reactive = !(on && allReactiveOff);
        for (const btn of Object.values(this._tabButtons ?? {}))
            btn.reactive = !(on && allReactiveOff);
        this._shelf?.setPassthrough(on);
    }

    get tab() {
        return this._tab;
    }

    openTab(id) {
        if (TABS.includes(id) && this._tabButtons[id]?.visible)
            this._showTab(id);
    }

    // Returns true when the size changed, so the owner can relayout the island.
    setExpandedSize(width, height) {
        const changed = width !== this.expandedSize[0] || height !== this.expandedSize[1];
        this.expandedSize = [width, height];
        // A narrow dashboard packs the tab strip tighter so every tab still fits.
        if (width < 560)
            this._tabBar.add_style_class_name('di-dash-tabs-tight');
        else
            this._tabBar.remove_style_class_name('di-dash-tabs-tight');
        return changed;
    }

    // Called after the island takes its grab (which moves key focus to the island).
    focusInput() {
        this._tabs[this._tab].focus?.();
    }

    setTabEnabled(id, enabled) {
        const btn = this._tabButtons?.[id];
        if (!btn)
            return;
        btn.visible = Boolean(enabled);
        if (!enabled && this._tab === id)
            this._showTab('calendar');
    }

    setShelfEnabled(enabled) {
        this.setTabEnabled('shelf', enabled);
    }

    setWeather(data) {
        this._calendar.setWeather(data);
    }

    setClipboard(items) {
        this._clipboard.update(items);
    }

    setNotes(text) {
        this._notes.setText(text);
    }

    setAiBackend(id, hint) {
        this._ai.setBackend(id, hint);
    }

    setAiReply(error, text) {
        this._ai.setReply(error, text);
    }

    // call tab: the tab is listed only while a call is active.
    setCallHandlers(handlers) {
        this._call.handlers = handlers;
    }

    setCallState(state) {
        if (this._destroyed)
            return;
        this._call.update(state);
        this.setTabEnabled('call', state.active);
    }

    setTimerState(data) {
        this._timer?.update(data);
    }

    // Sideways anywhere, or any direction over the tab bar, moves one tab per swipe or
    // wheel click. Vertical elsewhere goes on to the lists and then the island's swap.
    _onScroll(event, target) {
        const {axis, step} = this._scrollStepper.feed(event);
        const overTabs = this._tabBar.contains(target);
        if (axis !== 'x' && !overTabs)
            return Clutter.EVENT_PROPAGATE;
        if (step) {
            const shown = TABS.filter(id => this._tabButtons[id].visible);
            const index = shown.indexOf(this._tab) + step;
            if (index >= 0 && index < shown.length)
                this._showTab(shown[index]);
        }
        return Clutter.EVENT_STOP;
    }

    _showTab(id) {
        this._tab = id;
        for (const tab of TABS) {
            this._tabs[tab].actor.visible = tab === id;
            if (tab === id)
                this._tabButtons[tab].add_style_class_name('di-dash-tab-active');
            else
                this._tabButtons[tab].remove_style_class_name('di-dash-tab-active');
        }
        // Typing tabs take the keyboard straight away (only possible while the island holds
        // its grab, i.e. when it was opened by click or shortcut).
        if (this._expanded)
            this._tabs[id].focus?.();
        this._syncDetail();
    }

    // Only the System tab needs the provider's costlier detail sampling.
    _syncDetail() {
        const want = !this._destroyed && this._expanded && this._active && this._tab === 'system';
        if (want === this._detail)
            return;
        this._detail = want;
        this._actions.setDetail(want);
    }

    update(data) {
        if (this._destroyed)
            return;
        const sys = data.sysmon;
        this._compact.update(data.time, sys, data.shortDate);

        const nowSec = data.now ? data.now.to_unix() : Math.floor(Date.now() / 1000);
        this._calendar.update(data);
        this._system.update(sys);
        this._notifications.update(data.notifications, nowSec);

        const count = data.notifications?.items?.length ?? 0;
        this._badge.text = count > 99 ? '99+' : String(count);
        this._badge.visible = count > 0;
    }

    setExpanded(expanded) {
        const opening = expanded && !this._expanded;
        this._expanded = expanded;
        if (!expanded)
            this._calendar.reset();
        if (opening)
            this._tabs[this._tab].focus?.();
        this._syncDetail();
    }

    setActive(active) {
        this._active = active;
        this._syncDetail();
    }

    destroy() {
        if (this._destroyed)
            return;
        this._expanded = false;
        this._syncDetail();
        this._destroyed = true;
        // Indicators belong to other extensions and outlive this view.
        for (const [child, id] of this._trayVisIds) {
            try {
                child.disconnect(id);
            } catch {
                // Already finalized along with its owner.
            }
        }
        this._trayVisIds.clear();
        this._signals.destroy();
        this._shelf?.destroy();
        this._shelf = null;
        this._call.destroy(); // call tab (before its actor goes with the body)
        this.actor.destroy();
        this._compact.destroy();
    }
}
