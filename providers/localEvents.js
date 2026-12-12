// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
import GLib from 'gi://GLib';

import {DataFile} from '../core/dataFile.js';
import {dayKey, dayKeyOf, formatTime, parse} from '../core/eventParse.js';

const CAPACITY = 2000;
const KEEP_DAYS = 400;

const validDate = key => /^\d{4}-\d{2}-\d{2}$/.test(key) &&
    GLib.DateTime.new_local(+key.slice(0, 4), +key.slice(5, 7), +key.slice(8, 10), 0, 0, 0) !== null;

// The user's own events, kept in $XDG_DATA_HOME/dynamic-island/events.json (same folder as
// the scratchpad). All file access is async; saves are debounced and flushed on destroy.
// Event: {id, title, date: 'YYYY-MM-DD', start: 'HH:MM' | null, end: 'HH:MM' | null}
export class LocalEvents {
    constructor(onChange) {
        this._onChange = onChange;
        this._events = [];
        this._nextId = 1;
        this._file = new DataFile('events.json', {
            delayMs: 400,
            label: 'the calendar',
            serialize: () => JSON.stringify({events: this._events.map(({title, date, start, end}) => ({title, date, start, end}))}),
        });
        this._file.load(text => {
            try {
                if (text !== null)
                    this._adopt(JSON.parse(text));
            } catch {
                // An unreadable file is just an empty calendar; it is rewritten on the next change.
            }
            this._onChange?.();
        });
    }

    get events() {
        return this._events;
    }

    // Events added before the load finished stay; the file's ones are merged under them.
    _adopt(data) {
        const today = GLib.DateTime.new_now_local();
        const cutoff = dayKeyOf(today.add_days(-KEEP_DAYS));
        const raw = Array.isArray(data?.events) ? data.events : [];
        const loaded = raw.filter(e =>
            typeof e?.title === 'string' && typeof e.date === 'string' && e.date >= cutoff && validDate(e.date));
        const pending = this._events;
        this._events = loaded.map(e => ({
            id: 0, title: e.title, date: e.date,
            start: typeof e.start === 'string' ? e.start : null,
            end: typeof e.end === 'string' ? e.end : null,
        }));
        this._events.push(...pending);
        this._events.forEach(e => (e.id = this._nextId++));
        this._sort();
        // Pruned or merged: the file no longer matches what is held.
        if (loaded.length !== raw.length || pending.length)
            this._changed();
    }

    // Day, then start ("HH:MM" sorts as text; all-day first), then insertion order.
    _sort() {
        this._events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
            ((a.start ?? '') < (b.start ?? '') ? -1 : (a.start ?? '') > (b.start ?? '') ? 1 : 0) || a.id - b.id);
    }

    eventsOn(date) {
        return this._events.filter(e => e.date === date);
    }

    // Day-of-month numbers of `month` (1-12) that hold an event.
    busyDays(year, month) {
        const prefix = dayKey(year, month, 1).slice(0, 8);
        const days = new Set();
        for (const e of this._events) {
            if (e.date.startsWith(prefix))
                days.add(Number(e.date.slice(8)));
        }
        return days;
    }

    // text: "Dinner 20:00". Returns the new event, or null when the date or title is unusable.
    add(date, text) {
        const parsed = parse(text);
        if (!parsed || !validDate(date))
            return null;
        const event = {
            id: this._nextId++, title: parsed.title, date,
            start: parsed.start === null ? null : formatTime(parsed.start),
            end: parsed.end === null ? null : formatTime(parsed.end),
        };
        this._events.push(event);
        this._sort();
        if (this._events.length > CAPACITY)
            this._events.splice(0, this._events.length - CAPACITY);
        this._changed();
        return event;
    }

    remove(id) {
        const before = this._events.length;
        this._events = this._events.filter(e => e.id !== id);
        if (this._events.length === before)
            return false;
        this._changed();
        return true;
    }

    _changed() {
        this._file.touch();
        this._onChange?.();
    }

    destroy() {
        this._onChange = null;
        this._file.destroy();
    }
}
