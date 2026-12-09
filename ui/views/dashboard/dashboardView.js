import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {SignalTracker} from '../../../core/signals.js';
import {CalendarTab} from './calendarTab.js';
import {SystemTab} from './systemTab.js';
import {NotificationsTab} from './notificationsTab.js';
import {TimerTab} from './timerTab.js';
import {ShelfView} from '../shelfView.js';
import {makeGlyph} from './graph.js';
import {formatPercent, NO_VALUE} from './format.js';
import {label} from './widgets.js';

const TABS = ['calendar', 'system', 'notifications', 'timer', 'shelf'];
const TAB_TITLES = {
    calendar: 'Calendar',
    system: 'System',
    notifications: 'Notifications',
    timer: 'Timer',
    shelf: 'Shelf',
};

// Idle pill (time, CPU, RAM) and the tabbed dashboard it opens into. Talks only to the
// `actions` callbacks, never to D-Bus or the filesystem.
// actions: {setDetail(on), activate(id), dismiss(id), clearAll(), setDnd(on)}
export class DashboardView {
    constructor(actions) {
        this.autoExpand = false;
        // Opened dashboards close by clicking outside the island, not on their background.
        this.stayOpenOnClick = true;
        // Wide enough for "12:59 PM" plus two readouts at 100 %; checked against the real font.
        this.compactSize = [200, 32];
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
        this.compactActor = new St.BoxLayout({style_class: 'di-dash-compact', x_expand: true});
        this._time = label('', 'di-dash-compact-time', {x_expand: true});
        this._cpuText = label(NO_VALUE, 'di-dash-compact-value');
        this._ramText = label(NO_VALUE, 'di-dash-compact-value');
        this.compactActor.add_child(this._time);
        this.compactActor.add_child(this._stat('cpu', this._cpuText));
        this.compactActor.add_child(this._stat('ram', this._ramText));
    }

    _stat(kind, text) {
        const box = new St.BoxLayout({style_class: 'di-dash-compact-stat', y_align: Clutter.ActorAlign.CENTER});
        const glyph = makeGlyph(kind);
        glyph.y_align = Clutter.ActorAlign.CENTER;
        box.add_child(glyph);
        box.add_child(text);
        return box;
    }

    _buildExpanded() {
        this.actor = new St.BoxLayout({style_class: 'di-dash', vertical: true, x_expand: true, y_expand: true});

        this._tabBar = new St.BoxLayout({style_class: 'di-dash-tabs', reactive: true, x_align: Clutter.ActorAlign.CENTER});
        this._signals.connect(this._tabBar, 'scroll-event', (_a, event) => this._onScroll(event));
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

        this._calendar = new CalendarTab();
        this._system = new SystemTab();
        this._notifications = new NotificationsTab(this._actions);
        this._timer = new TimerTab(this._actions);
        this._shelf = new ShelfView({onCountChanged: c => this._syncShelfBadge(c)});
        this._tabs = {
            calendar: this._calendar,
            system: this._system,
            notifications: this._notifications,
            timer: this._timer,
            shelf: this._shelf,
        };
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
        const sync = () => (this._trayRow.visible = this.trayBox.get_n_children() > 0);
        this._signals.connect(this.trayBox, 'child-added', sync);
        this._signals.connect(this.trayBox, 'child-removed', sync);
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

    openTab(id) {
        if (TABS.includes(id) && this._tabButtons[id]?.visible)
            this._showTab(id);
    }

    setShelfEnabled(enabled) {
        const btn = this._tabButtons?.shelf;
        if (!btn)
            return;
        btn.visible = Boolean(enabled);
        if (!enabled && this._tab === 'shelf')
            this._showTab('calendar');
    }

    setTimerState(data) {
        this._timer?.update(data);
    }

    _onScroll(event) {
        const direction = event.get_scroll_direction();
        let step = 0;
        if (direction === Clutter.ScrollDirection.UP)
            step = -1;
        else if (direction === Clutter.ScrollDirection.DOWN)
            step = 1;
        else if (direction === Clutter.ScrollDirection.SMOOTH)
            step = Math.sign(event.get_scroll_delta()[1]);
        if (step === 0)
            return Clutter.EVENT_PROPAGATE;
        const index = TABS.indexOf(this._tab) + step;
        if (index >= 0 && index < TABS.length)
            this._showTab(TABS[index]);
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
        this._time.text = data.time ?? '';
        const sys = data.sysmon;
        this._cpuText.text = formatPercent(sys?.cpu?.percent);
        this._ramText.text = formatPercent(sys?.mem?.percent);

        const nowSec = data.now ? data.now.to_unix() : Math.floor(Date.now() / 1000);
        this._calendar.update(data);
        this._system.update(sys);
        this._notifications.update(data.notifications, nowSec);

        const count = data.notifications?.items?.length ?? 0;
        this._badge.text = count > 99 ? '99+' : String(count);
        this._badge.visible = count > 0;
    }

    setExpanded(expanded) {
        this._expanded = expanded;
        if (!expanded)
            this._calendar.reset();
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
        this._signals.destroy();
        this._shelf?.destroy();
        this._shelf = null;
        this.actor.destroy();
        this.compactActor.destroy();
    }
}
