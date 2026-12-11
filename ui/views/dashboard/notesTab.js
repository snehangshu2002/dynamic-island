import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {label} from './widgets.js';
import {VERTICAL} from '../../../core/compat.js';

// Multi-line scratchpad. Each edit is handed to setNotes(); the provider debounces the save.
// actions: {setNotes(text), copyText(text)}
export class NotesTab {
    constructor(actions) {
        this._actions = actions;
        this._loading = false;

        this.actor = new St.BoxLayout({style_class: 'di-dash-notes', ...VERTICAL, x_expand: true, y_expand: true});
        const head = new St.BoxLayout({style_class: 'di-dash-notif-head'});
        head.add_child(label('Scratchpad', 'di-dash-section-title', {x_expand: true}));
        const copy = new St.Button({style_class: 'di-dash-button', label: 'Copy all'});
        copy.connect('clicked', () => this._actions.copyText(this.entry.text));
        const clear = new St.Button({style_class: 'di-dash-button', label: 'Clear'});
        clear.connect('clicked', () => {
            this.entry.text = '';
        });
        head.add_child(copy);
        head.add_child(clear);
        this.actor.add_child(head);

        this.entry = new St.Entry({
            style_class: 'di-dash-notes-entry',
            hint_text: 'Jot something down…',
            can_focus: true,
            x_expand: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.FILL,
        });
        const text = this.entry.clutter_text;
        text.single_line_mode = false;
        text.activatable = false;
        text.line_wrap = true;
        text.y_align = Clutter.ActorAlign.START;
        text.connect('text-changed', () => {
            if (!this._loading)
                this._actions.setNotes(this.entry.text);
        });
        const scroll = new St.ScrollView({
            style_class: 'di-dash-scroll',
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
        });
        const holder = new St.BoxLayout({...VERTICAL, x_expand: true, y_expand: true});
        holder.add_child(this.entry);
        scroll.add_child(holder);
        this.actor.add_child(scroll);
    }

    // The text loaded from disk; doesn't count as an edit.
    setText(text) {
        this._loading = true;
        try {
            this.entry.text = text ?? '';
        } finally {
            this._loading = false;
        }
    }

    focus() {
        this.entry.grab_key_focus();
    }
}
