import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {label} from './widgets.js';
import {parse} from '../../../core/eventParse.js';
import {VERTICAL} from '../../../core/compat.js';

const PREVIEW_DELAY_MS = 120;
const SLIDE_PX = 8;
const IN_MS = 220;
const OUT_MS = 200;
// An event with no end counts as finished this long after it starts.
const OPEN_ENDED_MS = 30 * 60 * 1000;

function formatMinutes(minutes, twelve) {
    const h = Math.floor(minutes / 60);
    const m = String(minutes % 60).padStart(2, '0');
    if (!twelve)
        return `${String(h).padStart(2, '0')}:${m}`;
    return `${((h + 11) % 12) + 1}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

export function timeRange(startMin, endMin, twelve) {
    if (startMin === null)
        return 'All day';
    const start = formatMinutes(startMin, twelve);
    return endMin === null ? start : `${start}–${formatMinutes(endMin, twelve)}`;
}

// The events of one day plus a line to add another ("Dinner 20:00"). Pure view: events come
// from `model` (CalendarEvents) and edits go back to it; the model's 'changed' makes the owner
// call refresh(), which diffs rows so only new ones slide in and removed ones fade out.
export class Agenda {
    constructor() {
        this._model = null;
        this._rows = new Map();
        this._key = null;
        this._twelve = false;
        this._previewId = 0;
        this._destroyed = false;

        this.actor = new St.BoxLayout({style_class: 'di-dash-agenda', ...VERTICAL, x_expand: true, y_expand: true});
        this._head = label('', 'di-dash-agenda-head', {x_align: Clutter.ActorAlign.START});
        this.actor.add_child(this._head);

        const entryRow = new St.BoxLayout({style_class: 'di-dash-agenda-add', x_expand: true});
        this.entry = new St.Entry({
            style_class: 'di-dash-agenda-entry',
            hint_text: 'e.g. Dinner 20:00',
            can_focus: true,
            x_expand: true,
        });
        this.entry.clutter_text.connect('text-changed', () => this._schedulePreview());
        this.entry.clutter_text.connect('activate', () => this._add());
        this._preview = label('', 'di-dash-agenda-preview');
        // At the narrowest dashboard a 12 h range must give way, not widen the column.
        this._preview.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        entryRow.add_child(this.entry);
        entryRow.add_child(this._preview);
        this.actor.add_child(entryRow);

        this._scroll = new St.ScrollView({
            style_class: 'di-dash-scroll di-dash-agenda-scroll',
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
        });
        this._list = new St.BoxLayout({...VERTICAL, x_expand: true});
        this._empty = label('No events', 'di-dash-agenda-empty', {x_align: Clutter.ActorAlign.START});
        this._list.add_child(this._empty);
        this._scroll.add_child(this._list);
        this.actor.add_child(this._scroll);
    }

    // model: a CalendarEvents, or null while there is none (the list then stays empty).
    setModel(model) {
        this._model = model;
        this._key = null;
    }

    setTwelveHour(twelve) {
        this._twelve = twelve;
    }

    // key: 'YYYY-MM-DD' of the day shown; heading: "Today", "Fri 12 Dec".
    show(key, heading) {
        this._head.text = heading;
        this.refresh(key);
    }

    refresh(key = this._key) {
        if (this._destroyed || !key || !this._model) {
            if (!this._model)
                this._clearRows();
            return;
        }
        const events = this._model.eventsOn(key);
        const sameDay = key === this._key;
        this._key = key;
        if (!sameDay) {
            // Another day: swap the whole list at once, no animation.
            this._clearRows();
        }
        const now = Date.now();
        const wanted = new Set(events.map(e => e.key));
        for (const [k, row] of [...this._rows]) {
            if (!wanted.has(k)) {
                this._rows.delete(k);
                this._fadeOut(row);
            }
        }
        let previous = null;
        for (const ev of events) {
            let row = this._rows.get(ev.key);
            if (!row) {
                row = this._buildRow(ev);
                this._rows.set(ev.key, row);
                const at = previous ? this._list.get_children().indexOf(previous) + 1 : 0;
                this._list.insert_child_at_index(row, at);
                if (sameDay)
                    this._slideIn(row);
            }
            row._time.text = timeRange(ev.startMin, ev.endMin, this._twelve);
            const done = ev.endMs !== null ? ev.endMs <= now : ev.allDay ? false : ev.startMs + OPEN_ENDED_MS <= now;
            row.remove_style_class_name('di-dash-ev-done');
            if (done || this._dayOver(key, now))
                row.add_style_class_name('di-dash-ev-done');
            previous = row;
        }
        this._empty.visible = events.length === 0;
    }

    _clearRows() {
        for (const row of this._rows.values())
            row.destroy();
        this._rows.clear();
        this._empty.visible = true;
    }

    _dayOver(key, now) {
        return new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10) + 1).getTime() <= now;
    }

    _buildRow(ev) {
        const row = new St.BoxLayout({style_class: 'di-dash-ev-row', x_expand: true, reactive: true, track_hover: true});
        const dot = new St.Widget({
            style_class: `di-dash-ev-dot ${ev.local ? 'di-dash-ev-local' : 'di-dash-ev-desktop'}`,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const title = label(ev.title, 'di-dash-ev-title', {x_expand: true});
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        row._time = label('', 'di-dash-ev-time');
        row.add_child(dot);
        row.add_child(title);
        row.add_child(row._time);
        if (ev.local) {
            // Hidden until the row is hovered or the button is focused; desktop events are read-only.
            const del = new St.Button({
                style_class: 'di-dash-ev-del',
                child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
                can_focus: true,
                opacity: 0,
                accessible_name: 'Delete event',
            });
            const show = on => del.ease({opacity: on ? 255 : 0, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            row.connect('notify::hover', () => show(row.hover || del.has_key_focus()));
            del.connect('key-focus-in', () => show(true));
            del.connect('key-focus-out', () => show(row.hover));
            del.connect('clicked', () => this._model?.remove(ev.id));
            row.add_child(del);
        }
        return row;
    }

    _slideIn(row) {
        row.opacity = 0;
        row.translation_y = SLIDE_PX;
        row.ease({opacity: 255, translation_y: 0, duration: IN_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
    }

    _fadeOut(row) {
        row.reactive = false;
        row.ease({
            opacity: 0,
            duration: OUT_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => !this._destroyed && row.destroy(),
        });
    }

    // Live "→ 20:00" next to the entry while typing; debounced so fast typing parses once.
    _schedulePreview() {
        if (this._previewId)
            GLib.source_remove(this._previewId);
        this._previewId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PREVIEW_DELAY_MS, () => {
            this._previewId = 0;
            this._updatePreview();
            return GLib.SOURCE_REMOVE;
        });
    }

    _updatePreview() {
        const text = this.entry.text.trim();
        const parsed = text ? parse(text) : null;
        this._preview.text = !text ? '' : !parsed ? 'needs a title'
            : `→ ${timeRange(parsed.start, parsed.end, this._twelve)}`;
    }

    _add() {
        const text = this.entry.text.trim();
        if (!text || !this._key || !this._model?.add(this._key, text))
            return;
        if (this._previewId) {
            GLib.source_remove(this._previewId);
            this._previewId = 0;
        }
        this.entry.text = '';
        this._preview.text = '';
    }

    focus() {
        this.entry.grab_key_focus();
    }

    destroy() {
        this._destroyed = true;
        if (this._previewId)
            GLib.source_remove(this._previewId);
        this._previewId = 0;
        this._model = null;
    }
}
