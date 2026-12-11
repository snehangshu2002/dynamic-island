// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian (binding follows Isle's calendar page _bindSource/_askRange)
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Checked against GNOME Shell 46 (ui/dateMenu.js, ui/calendar.js): the date menu keeps its
// DBusEventSource in `_eventSource`; requestRange(begin, end) and getEvents(begin, end) take
// and return JS Dates, and 'changed' fires when the calendar server sends new events.
const GRID_SPAN_MS = 60 * 24 * 3600 * 1000;

// Read-only view of the desktop's calendars (Evolution Data Server, through the shell's own
// event source). The server keeps one requested range for everyone and drops events outside
// it, so the shell's request is wrapped to cover the union of its range and ours.
// Anything unexpected about the source's shape quietly leaves this feature off.
export class DesktopCalendar {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._source = null;
        this._changedId = 0;
        this._original = null;
        this._prior = null;
        this._wrapper = null;
        this._shellRange = null;
        this._ourRange = null;
    }

    // Looked up again each time: the shell replaces the date menu's source at the lock screen.
    _bind() {
        const source = Main.panel?.statusArea?.dateMenu?._eventSource ?? null;
        if (source === this._source)
            return;
        this._unbind();
        if (typeof source?.requestRange !== 'function' || typeof source.getEvents !== 'function' ||
            typeof source.connect !== 'function')
            return;
        this._source = source;
        this._changedId = source.connect('changed', () => this._onChanged?.());
        const [begin, end] = [source._lastRequestBegin, source._lastRequestEnd];
        if (begin && end && end - begin <= GRID_SPAN_MS)
            this._shellRange = [begin, end];
        // Another extension's own wrapper stays under ours.
        this._prior = Object.hasOwn(source, 'requestRange') ? source.requestRange : null;
        const original = this._original = source.requestRange;
        this._wrapper = (begin2, end2) => {
            // Unbound but still called (someone wrapped on top of us): straight through.
            if (this._source !== source)
                return original.call(source, begin2, end2);
            this._shellRange = [begin2, end2];
            return this._ask();
        };
        source.requestRange = this._wrapper;
    }

    _unbind() {
        const source = this._source;
        if (!source)
            return;
        const shellRange = this._shellRange;
        if (source.requestRange === this._wrapper) {
            if (this._prior)
                source.requestRange = this._prior;
            else
                delete source.requestRange;
        }
        if (this._changedId)
            source.disconnect(this._changedId);
        this._changedId = 0;
        const original = this._original;
        this._source = this._wrapper = this._original = this._prior = this._shellRange = null;
        // Give the server back the shell's own range, no wider than it asked.
        try {
            if (shellRange)
                original.call(source, ...shellRange);
        } catch {
            // The source may be mid-teardown.
        }
    }

    _ask() {
        const ranges = [this._shellRange, this._ourRange].filter(Boolean);
        if (!this._source || !ranges.length)
            return;
        const begin = new Date(Math.min(...ranges.map(r => r[0])));
        const end = new Date(Math.max(...ranges.map(r => r[1])));
        try {
            this._original.call(this._source, begin, end);
        } catch (e) {
            console.warn(`dynamic-island: could not ask for calendar events: ${e.message}`);
        }
    }

    get available() {
        this._bind();
        return Boolean(this._source);
    }

    // [begin, end) Dates the island wants events for.
    setRange(begin, end) {
        this._ourRange = [begin, end];
        this._bind();
        this._ask();
    }

    // Raw {id, date, end, summary} of the events overlapping [begin, end).
    events(begin, end) {
        this._bind();
        try {
            return this._source?.getEvents(begin, end) ?? [];
        } catch (e) {
            console.warn(`dynamic-island: could not read calendar events: ${e.message}`);
            return [];
        }
    }

    destroy() {
        this._unbind();
        this._onChanged = null;
        this._ourRange = null;
    }
}
