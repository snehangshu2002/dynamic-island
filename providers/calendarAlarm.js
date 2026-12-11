// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian (the once-per-occurrence rule follows Isle's calendar alarms)
import GLib from 'gi://GLib';

import {ALERT_ID} from '../core/alerts.js';
import {Priority} from '../core/activityQueue.js';
import {SignalTracker} from '../core/signals.js';
import {dayKeyOf} from '../core/eventParse.js';

const NAP_SEC = 30;
const ALERT_MS = 6000;
const KEY = 'event-alarm-minutes';

// Alerts "event-alarm-minutes" before a timed event starts, through the shared alert
// activity. Only a moment crossed while this was running fires an alarm, so re-enabling after
// a lock never repeats one. Each occurrence fires once. Event titles are shown, never logged.
export class CalendarAlarm {
    constructor(queue, settings, calendar) {
        this._queue = queue;
        this._settings = settings;
        this._calendar = calendar;
        this._signals = new SignalTracker();
        this._fired = new Set();
        this._napId = 0;
        this._last = Date.now();
        this._signals.connect(settings, `changed::${KEY}`, () => this._sync());
        this._sync();
    }

    get _leadMs() {
        return this._settings.get_int(KEY) * 60000;
    }

    _sync() {
        if (this._napId) {
            GLib.source_remove(this._napId);
            this._napId = 0;
        }
        this._fired.clear();
        this._last = Date.now();
        if (this._leadMs <= 0)
            return;
        this._napId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, NAP_SEC, () => {
            this._check();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _check() {
        const now = Date.now();
        const lead = this._leadMs;
        this._calendar.touch();
        const today = GLib.DateTime.new_now_local();
        // Tomorrow too: a 00:05 event is due the evening before.
        const events = [...this._calendar.eventsOn(dayKeyOf(today)), ...this._calendar.eventsOn(dayKeyOf(today.add_days(1)))];
        for (const ev of events) {
            if (ev.allDay)
                continue;
            const due = ev.startMs - lead;
            const id = `${ev.key}@${ev.startMs}`;
            if (this._fired.has(id) || due <= this._last || due > now || ev.startMs <= now)
                continue;
            this._fired.add(id);
            this._alert(ev, lead);
        }
        this._last = now;
        // Keys of finished occurrences are not needed again.
        if (this._fired.size > 200)
            this._fired.clear();
    }

    _alert(ev, lead) {
        this._queue?.push({
            id: ALERT_ID,
            source: 'calendar',
            priority: Priority.ALERT,
            view: 'alert',
            data: {icon: 'alarm-symbolic', title: ev.title, detail: `in ${Math.round(lead / 60000)} min`, tone: 'warn', motion: 'ring'},
            timeoutMs: ALERT_MS,
            sticky: false,
        });
    }

    destroy() {
        if (this._napId)
            GLib.source_remove(this._napId);
        this._napId = 0;
        this._signals.destroy();
        this._fired.clear();
        this._queue = this._calendar = this._settings = null;
    }
}
