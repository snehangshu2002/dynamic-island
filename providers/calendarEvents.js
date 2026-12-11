// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian (merging follows Isle's calendar page _eventsOn/_busyDays)
import {DesktopCalendar} from './desktopCalendar.js';
import {LocalEvents} from './localEvents.js';
import {SignalTracker} from '../core/signals.js';

const DAY_MS = 24 * 3600 * 1000;
const SETTING = 'show-desktop-calendars';

const dateOfKey = key => new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
const minutesOf = hhmm => {
    if (!hhmm)
        return null;
    const [h, m] = hhmm.split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};
const sinceMidnight = d => d.getHours() * 60 + d.getMinutes();

// Everything the calendar tab and the alarm know about events: the user's own (local file)
// plus, when the setting is on, the desktop's calendars read through the date menu's event
// source. No UI and no D-Bus of its own.
//
// Event: {key, id (local only, else null), local, title, allDay, startMs, endMs (or null),
//         startMin, endMin (minutes after midnight on the asked day, or null)}
export class CalendarEvents {
    constructor(settings) {
        this._settings = settings;
        this._listeners = new Map();
        this._nextListener = 1;
        this._range = null;
        this._desktop = null;
        this._signals = new SignalTracker();
        this._local = new LocalEvents(() => this._emit());
        this._signals.connect(settings, `changed::${SETTING}`, () => this._syncDesktop());
        this._syncDesktop();
    }

    // cb(): called whenever events may have changed. Returns an id for disconnect().
    connect(cb) {
        const id = this._nextListener++;
        this._listeners.set(id, cb);
        return id;
    }

    disconnect(id) {
        this._listeners.delete(id);
    }

    _emit() {
        for (const cb of [...this._listeners.values()])
            cb();
    }

    get hasDesktop() {
        return Boolean(this._desktop);
    }

    _syncDesktop() {
        const on = this._settings.get_boolean(SETTING);
        if (on && !this._desktop) {
            this._desktop = new DesktopCalendar(() => this._emit());
            this._applyRange();
        } else if (!on && this._desktop) {
            this._desktop.destroy();
            this._desktop = null;
        } else {
            return;
        }
        this._emit();
    }

    // [begin, end) Dates the calendar tab shows; today to the day after tomorrow is always
    // included, because the alarm looks at those.
    setRange(begin, end) {
        this._range = [begin, end];
        this._applyRange();
    }

    // Re-asked as the days pass; equal ranges cost nothing downstream.
    touch() {
        this._applyRange();
    }

    _applyRange() {
        if (!this._desktop)
            return;
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const ends = [new Date(today.getTime() + 3 * DAY_MS), ...(this._range ? [this._range[1]] : [])];
        const begins = [today, ...(this._range ? [this._range[0]] : [])];
        this._desktop.setRange(new Date(Math.min(...begins)), new Date(Math.max(...ends)));
    }

    // Events on date 'YYYY-MM-DD': all-day first, then by start.
    eventsOn(date) {
        const begin = dateOfKey(date);
        const end = new Date(begin.getFullYear(), begin.getMonth(), begin.getDate() + 1);
        const events = [];
        if (this._desktop) {
            for (const ev of this._desktop.events(begin, end)) {
                const startMs = Math.max(ev.date.getTime(), begin.getTime());
                const endMs = Math.min(ev.end.getTime(), end.getTime());
                const allDay = ev.date <= begin && ev.end >= end;
                events.push({
                    key: `d:${ev.id ?? ev.summary}@${ev.date.getTime()}`, id: null, local: false,
                    title: ev.summary || 'Untitled', allDay,
                    startMs, endMs: endMs > startMs && endMs < end.getTime() ? endMs : null,
                    startMin: allDay ? null : sinceMidnight(new Date(startMs)),
                    endMin: !allDay && endMs > startMs && endMs < end.getTime() ? sinceMidnight(new Date(endMs)) : null,
                });
            }
        }
        for (const ev of this._local.eventsOn(date)) {
            const startMin = minutesOf(ev.start);
            const endMin = minutesOf(ev.end);
            const at = min => new Date(begin.getFullYear(), begin.getMonth(), begin.getDate(), 0, min).getTime();
            events.push({
                key: `l:${ev.id}`, id: ev.id, local: true, title: ev.title, allDay: startMin === null,
                startMs: startMin === null ? begin.getTime() : at(startMin),
                endMs: startMin !== null && endMin !== null ? at(endMin) : null,
                startMin, endMin: startMin === null ? null : endMin,
            });
        }
        return events.sort((a, b) => (b.allDay - a.allDay) || (a.startMs - b.startMs) || a.title.localeCompare(b.title));
    }

    // Day-of-month numbers of `month` (1-12) that hold events.
    busyDays(year, month) {
        const busy = this._local.busyDays(year, month);
        if (this._desktop) {
            const begin = new Date(year, month - 1, 1);
            const end = new Date(year, month, 1);
            for (const ev of this._desktop.events(begin, end)) {
                // Each day the event touches, within the month.
                const from = new Date(Math.max(ev.date, begin));
                let day = new Date(from.getFullYear(), from.getMonth(), from.getDate());
                do {
                    busy.add(day.getDate());
                    day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
                } while (day < end && day < ev.end);
            }
        }
        return busy;
    }

    // Returns the stored event, or null when the text has no title.
    add(date, text) {
        return this._local.add(date, text);
    }

    // Only the user's own events can be deleted.
    remove(id) {
        return this._local.remove(id);
    }

    destroy() {
        this._signals.destroy();
        this._desktop?.destroy();
        this._desktop = null;
        this._local.destroy();
        this._local = null;
        this._listeners.clear();
    }
}
