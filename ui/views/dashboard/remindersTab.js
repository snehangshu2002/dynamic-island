// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
//
// Reminder list (: check ring, strike, linger, fold-away,
// inline rename, add row). The daemon calls became the `actions` callbacks and the timers are
// plain GLib sources, so nothing here outlives the tab.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {label} from './widgets.js';
import {ReminderRow, AddRow, onHover, wrapLines} from './reminderRow.js';
import {VERTICAL} from '../../../core/compat.js';

const TICK_MS = 200;
// A ticked reminder stays struck through this long, so a second tap can undo it.
const LINGER_MS = 900;
const LEAVE_MS = 260;
const STRIKE_MS = 180;
const ARRIVE_MS = 220;

// To-do tab, optional. Rows are keyed by item and rebuilt only when that item changed.
// actions: {addTodo(text), renameTodo(id, text), completeTodo(id), removeTodo(id)}
export class RemindersTab {
    constructor(actions) {
        this._actions = actions;
        this._items = [];
        this._renaming = null;
        // Ticked a moment ago and on their way out; the list holds still meanwhile.
        this._leaving = new Set();
        this._rows = new Map();
        this._known = null;
        this._timers = new Map();
        this._destroyed = false;

        this.actor = new St.BoxLayout({style_class: 'di-dash-reminders', ...VERTICAL, x_expand: true, y_expand: true});
        const head = new St.BoxLayout({style_class: 'di-dash-notif-head'});
        head.add_child(label('Reminders', 'di-dash-section-title', {x_expand: true}));
        this._count = label('0', 'di-reminders-count');
        head.add_child(this._count);
        this.actor.add_child(head);

        this._list = new St.BoxLayout({style_class: 'di-reminder-list', ...VERTICAL, x_expand: true});
        this._scroll = new St.ScrollView({
            style_class: 'di-dash-scroll',
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
        });
        this._scroll.add_child(this._list);
        this._addRow = new AddRow({onAdd: text => this._add(text)});
        this._newRow = this._addRow.actor;
        this._empty = label('No reminders', 'di-reminders-empty', {x_align: Clutter.ActorAlign.CENTER, y_expand: true});
        const middle = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true, y_expand: true});
        middle.add_child(this._scroll);
        middle.add_child(this._empty);
        this.actor.add_child(middle);

        this.actor.connect('destroy', () => this._onDestroy());
        this._update();
    }

    // Called by the view on load and after every change in the store.
    setItems(items) {
        this._items = [...(items ?? [])].sort((a, b) => a.id - b.id);
        this._update();
    }

    focus() {
        this._addRow.focus();
    }

    _later(name, ms, fn) {
        this._cancel(name);
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timers.delete(name);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._timers.set(name, id);
    }

    _cancel(name) {
        const id = this._timers.get(name);
        if (id) {
            GLib.source_remove(id);
            this._timers.delete(name);
        }
    }

    _onDestroy() {
        this._destroyed = true;
        for (const id of this._timers.values())
            GLib.source_remove(id);
        this._timers.clear();
        // A tick still lingering is as good as confirmed once the tab is gone.
        for (const id of this._leaving)
            this._actions.completeTodo?.(id);
        this._leaving.clear();
    }

    // Building

    _revealNew() {
        this._later('reveal-new', 40, () => {
            const adjustment = this._scroll.vadjustment;
            adjustment.ease(adjustment.upper - adjustment.page_size,
                {duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        });
    }

    // Returns after adding; the row says why when the store refuses.
    _add(text) {
        if (!this._actions.addTodo?.(text))
            return false;
        this._revealNew();
        return true;
    }

    // Showing

    // Brings the rows in line with the store, unless a rename or a tick is under way.
    _update() {
        if (this._destroyed || this._renaming !== null || this._leaving.size > 0)
            return;
        const shown = this._items;
        this._count.text = String(shown.length);

        // The field stays in place (with its text and focus) while the rows above it are
        // rebuilt: taking it off the stage, even briefly, would drop the key focus.
        if (!this._newRow.get_parent())
            this._list.add_child(this._newRow);
        const keys = new Map(shown.map(item => [item.id, `${item.id}\n${item.text}`]));
        const going = [...this._rows].filter(([id, row]) => keys.get(id) !== row._key);
        // A focused field being destroyed upsets the input method: let go of it first.
        const focus = global.stage.get_key_focus();
        if (focus && going.some(([, row]) => row.contains(focus)))
            global.stage.set_key_focus(null);
        for (const [id, row] of going) {
            row.destroy();
            this._rows.delete(id);
        }
        // An item added while the list is on screen opens its row; on first showing all are there.
        const known = this.actor.mapped ? this._known : null;
        let previous = null;
        for (const item of shown) {
            let row = this._rows.get(item.id);
            if (!row) {
                row = this._row(item);
                row._key = keys.get(item.id);
                this._rows.set(item.id, row);
                if (previous)
                    this._list.insert_child_above(row, previous);
                else
                    this._list.insert_child_at_index(row, 0);
                if (known && !known.has(item.id))
                    this._arrive(row, item.id);
            } else if (row.get_previous_sibling() !== previous) {
                if (previous)
                    this._list.set_child_above_sibling(row, previous);
                else
                    this._list.set_child_below_sibling(row, null);
            }
            previous = row;
        }
        this._known = new Set(shown.map(item => item.id));
        this._empty.visible = shown.length === 0;
    }

    // Opens row from nothing to its height, fading in, while the rows below make room.
    _arrive(row, id) {
        const [, height] = row.get_preferred_height(this._list.width || -1);
        row.clip_to_allocation = true;
        row.height = 0;
        row.opacity = 0;
        row.ease({height, opacity: 255, duration: ARRIVE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        // Timer, not onStopped: a transition on a tab that got hidden may never report back.
        const name = `arrive-${id}`;
        row.connect('destroy', () => this._cancel(name));
        this._later(name, ARRIVE_MS + 40, () => {
            row.remove_all_transitions();
            row.opacity = 255;
            row.height = -1;
            row.clip_to_allocation = false;
        });
    }

    // One reminder: check ring, title (click to rename), hover x and hairline.
    _row(item) {
        const row = new ReminderRow({style_class: 'di-reminder', reactive: true, y_expand: false});

        // The ring, and a dot that pops into it when ticked.
        const dot = new St.Widget({style_class: 'di-reminder-dot', scale_x: 0, scale_y: 0, x_expand: true, y_expand: true});
        dot.set_pivot_point(0.5, 0.5);
        const check = new St.Button({
            style_class: 'di-reminder-check',
            child: dot,
            accessible_name: 'Mark as done',
            y_align: Clutter.ActorAlign.START,
        });
        row.add_child(check);

        const column = new St.BoxLayout({...VERTICAL, x_expand: true, y_expand: true});
        const content = new St.BoxLayout({style_class: 'di-reminder-content', y_expand: true});
        const titleBox = new St.Widget({style_class: 'di-reminder-title-box', layout_manager: new Clutter.BinLayout(),
            x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const title = label(item.text, 'di-reminder-title', {reactive: true, x_expand: true});
        wrapLines(title);
        title.connect('button-release-event', () => {
            // One rename at a time: starting another would rebuild the list mid focus change.
            if (this._renaming === null && !this._leaving.has(item.id))
                this._startRenaming(titleBox, title, item);
            return Clutter.EVENT_STOP;
        });
        // As wide as the box, scaled from the left to the text's width when ticked.
        const strike = new St.Widget({style_class: 'di-reminder-strike', scale_x: 0, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        strike.set_pivot_point(0, 0.5);
        titleBox.add_child(title);
        titleBox.add_child(strike);
        content.add_child(titleBox);

        // Once: a double click would otherwise remove what is already gone.
        let removing = false;
        const remove = new St.Button({
            style_class: 'di-reminder-remove',
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 10}),
            accessible_name: 'Delete reminder',
            y_align: Clutter.ActorAlign.START,
        });
        remove.connect('clicked', () => {
            if (!removing) {
                removing = true;
                this._actions.removeTodo?.(item.id);
            }
        });
        remove.opacity = 0;
        onHover(row, hovered => remove.ease({opacity: hovered ? 255 : 0, duration: 120}));
        content.add_child(remove);
        column.add_child(content);
        column.add_child(new St.Widget({style_class: 'di-reminder-line'}));
        row.add_child(column);

        check.connect('clicked', () => this._tick(item, {row, check, dot, title, strike}));
        return row;
    }

    // Ticks a reminder: the ring fills, the title is struck through, it lingers a moment (a
    // second tap undoes it), then fades and folds away and is deleted from the store.
    _tick(item, {row, check, dot, title, strike}) {
        // Folding away already: too late to undo.
        if (row._folding)
            return;
        const name = `leave-${item.id}`;
        const pop = shown => {
            dot.remove_all_transitions();
            dot.ease({
                scale_x: shown ? 1 : 0,
                scale_y: shown ? 1 : 0,
                duration: TICK_MS,
                mode: shown ? Clutter.AnimationMode.EASE_OUT_BACK : Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        };
        if (this._leaving.has(item.id)) {
            this._cancel(name);
            this._leaving.delete(item.id);
            check.remove_style_pseudo_class('checked');
            check.accessible_name = 'Mark as done';
            title.remove_style_class_name('di-reminder-done');
            pop(false);
            strike.remove_transition('scale-x');
            strike.ease({scale_x: 0, duration: STRIKE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            return;
        }
        // The text's own width as laid out; measured before restyling.
        const box = strike.get_parent()?.width ?? 0;
        const [textWidth] = title.clutter_text.get_layout().get_pixel_size();
        this._leaving.add(item.id);
        check.add_style_pseudo_class('checked');
        check.accessible_name = 'Not done';
        title.add_style_class_name('di-reminder-done');
        pop(true);
        strike.remove_transition('scale-x');
        strike.ease({
            scale_x: box > 0 ? Math.min(1, textWidth / box) : 1,
            duration: STRIKE_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        this._later(name, LINGER_MS, () => {
            row._folding = true;
            row.clip_to_allocation = true;
            row.ease({opacity: 0, height: 0, duration: LEAVE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            // Timer, not onStopped: finishing must not depend on the tab being on screen.
            this._later(`${name}-done`, LEAVE_MS + 40, () => {
                if (!this._leaving.delete(item.id))
                    return;
                // The store drops it and calls back into setItems; the freeze is already over.
                this._actions.completeTodo?.(item.id);
                this._update();
            });
        });
    }

    // Renaming

    // Swaps the title for a field; Enter or a click away saves, Esc cancels.
    _startRenaming(titleBox, title, item) {
        const entry = new St.Entry({style_class: 'di-reminder-field', text: item.text, x_expand: true, can_focus: true});
        titleBox.replace_child(title, entry);
        this._renaming = item.id;
        // Rebuilt once renamed, with the title back in place of the field.
        this._rows.get(item.id)._key = null;
        entry.grab_key_focus();
        entry.clutter_text.set_selection(0, -1);

        let finished = false;
        const finish = save => {
            if (finished)
                return;
            finished = true;
            const text = entry.text.trim();
            // After this event: it may come as focus moves, and the entry must outlive the move.
            // _renaming stays set until then, so no update rebuilds the row under the handler.
            this._later('renamed', 0, () => {
                this._renaming = null;
                if (save && text && text !== item.text)
                    this._actions.renameTodo?.(item.id, text);
                this._update();
            });
        };
        entry.clutter_text.connect('activate', () => finish(true));
        // Clicking elsewhere keeps the new name, as in Files.
        entry.clutter_text.connect('key-focus-out', () => finish(true));
        entry.clutter_text.connect('key-press-event', (_text, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            finish(false);
            return Clutter.EVENT_STOP;
        });
    }
}
