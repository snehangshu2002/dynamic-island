// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
//
// Row helpers (hover tracking, a row that is never shorter
// than it wants, wrapping titles).

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {label} from './widgets.js';
import {VERTICAL} from '../../../core/compat.js';

// Matches providers/todo.js MAX_TEXT.
const MAX_TITLE = 200;

// Calls callback(hovered) as the pointer enters or leaves actor, without St's :hover restyle of
// everything inside (rows have no :hover style).
export function onHover(actor, callback) {
    let hovered = false;
    const set = value => {
        if (value === hovered)
            return;
        hovered = value;
        callback(value);
    };
    actor.connect('enter-event', () => {
        set(true);
        return Clutter.EVENT_PROPAGATE;
    });
    actor.connect('leave-event', (_actor, event) => {
        const related = event.get_related();
        if (!related || !actor.contains(related))
            set(false);
        return Clutter.EVENT_PROPAGATE;
    });
    actor.connect('notify::mapped', () => {
        if (!actor.mapped)
            set(false);
    });
}

// A row never shorter than it wants: the scroll view lays rows out at their minimum height, and
// a box takes a wrapped title's minimum as one line.
export const ReminderRow = GObject.registerClass(
class ReminderRow extends St.BoxLayout {
    vfunc_get_preferred_height(forWidth) {
        const [, natural] = super.vfunc_get_preferred_height(forWidth);
        return [natural, natural];
    }

    // Shorter only while opening or folding: the contents keep their full height and are cut
    // below, because squeezed rings would be drawn at that size and stay blurred afterwards.
    vfunc_allocate(box) {
        const [, natural] = super.vfunc_get_preferred_height(box.get_width());
        if (box.get_height() >= natural) {
            super.vfunc_allocate(box);
            return;
        }
        const full = box.copy();
        full.y2 = box.y1 + natural;
        super.vfunc_allocate(full);
        this.set_allocation(box);
    }
});

export function wrapLines(lbl) {
    const text = lbl.clutter_text;
    text.line_wrap = true;
    text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
    text.ellipsize = Pango.EllipsizeMode.NONE;
}

// The last row: a faint ring and a field; typing a title and Enter adds it. Over the limit the
// field says so under it and Enter keeps what was typed.
// onAdd(text) -> true when the text was taken.
export class AddRow {
    constructor({onAdd}) {
        this._onAdd = onAdd;
        // Never y_expand: its column fills the row, and that would pass up to the list.
        this.actor = new St.BoxLayout({style_class: 'di-reminder di-reminder-new', y_expand: false});
        this.actor.add_child(new St.Widget({style_class: 'di-reminder-check di-reminder-faint', y_align: Clutter.ActorAlign.CENTER}));
        const column = new St.BoxLayout({...VERTICAL, x_expand: true, y_expand: true});
        this._entry = new St.Entry({style_class: 'di-reminder-field', hint_text: 'New reminder', can_focus: true, x_expand: true});
        const content = new St.BoxLayout({style_class: 'di-reminder-content', y_expand: true});
        content.add_child(this._entry);
        column.add_child(content);
        this._limit = label('', 'di-reminder-limit', {visible: false});
        column.add_child(this._limit);
        this.actor.add_child(column);

        const text = this._entry.clutter_text;
        text.connect('text-changed', () => this._syncLimit());
        text.connect('activate', () => this._submit());
        text.connect('key-press-event', (_text, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape || !this._entry.text)
                return Clutter.EVENT_PROPAGATE;
            // First Esc clears the field; with it empty Esc goes on to close the island.
            this._entry.text = '';
            return Clutter.EVENT_STOP;
        });
    }

    focus() {
        this._entry.grab_key_focus();
    }

    _submit() {
        const text = this._entry.text.trim();
        if (!text || this._syncLimit())
            return;
        if (this._onAdd(text)) {
            this._entry.text = '';
            return;
        }
        this._limit.text = 'The list is full';
        this._limit.visible = true;
    }

    // Whether the typed title is past MAX_TITLE; says so under the field while it is.
    _syncLimit() {
        const over = [...this._entry.text.trim()].length - MAX_TITLE;
        this._limit.visible = over > 0;
        if (over > 0)
            this._limit.text = `At most ${MAX_TITLE} characters: ${over} too many`;
        return over > 0;
    }
}
