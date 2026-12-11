import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {label} from './widgets.js';
import {formatAge} from './format.js';
import {VERTICAL} from '../../../core/compat.js';

const PREVIEW_CHARS = 120;
const THUMB_SIZE = 44;

function formatBytes(n) {
    if (n < 1024 * 1024)
        return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// Recent clipboard snippets and images: click one to copy it again, ✕ to forget it.
// actions: {copyClip(id), removeClip(id), clearClips()}
export class ClipboardTab {
    constructor(actions) {
        this._actions = actions;
        this._items = [];

        this.actor = new St.BoxLayout({style_class: 'di-dash-clips', ...VERTICAL, x_expand: true, y_expand: true});
        const head = new St.BoxLayout({style_class: 'di-dash-notif-head'});
        head.add_child(label('Recent copies', 'di-dash-section-title', {x_expand: true}));
        const clear = new St.Button({style_class: 'di-dash-button', label: 'Clear all'});
        clear.connect('clicked', () => this._actions.clearClips());
        head.add_child(clear);
        this.actor.add_child(head);

        this._scroll = new St.ScrollView({
            style_class: 'di-dash-scroll',
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
        });
        this._list = new St.BoxLayout({style_class: 'di-dash-notif-list', ...VERTICAL, x_expand: true});
        this._scroll.add_child(this._list);
        this.actor.add_child(this._scroll);
        this._empty = label('Copied text and images show up here (kept in memory only)', 'di-dash-empty-text',
            {x_align: Clutter.ActorAlign.CENTER, y_expand: true});
        this.actor.add_child(this._empty);
        this.update([]);
    }

    update(items) {
        this._items = items ?? [];
        this._list.destroy_all_children();
        const now = GLib.get_real_time() / 1e6;
        for (const item of this._items)
            this._list.add_child(this._row(item, now));
        this._empty.visible = this._items.length === 0;
        this._scroll.visible = !this._empty.visible;
    }

    _row(item, now) {
        const row = new St.BoxLayout({style_class: 'di-dash-notif di-dash-clip', x_expand: true});
        const main = new St.Button({style_class: 'di-dash-notif-main di-dash-clip-main', x_expand: true, can_focus: false});
        const box = new St.BoxLayout({...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        if (item.kind === 'image') {
            box.add_child(label(`Image · ${formatBytes(item.size)}`, 'di-dash-clip-text', {x_expand: true}));
        } else {
            const preview = item.text.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_CHARS);
            const text = label(preview, 'di-dash-clip-text', {x_expand: true});
            text.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            box.add_child(text);
        }
        box.add_child(label(formatAge(now, item.time), 'di-dash-clip-time'));
        if (item.kind === 'image') {
            // Decoded by St's texture cache off the main thread, straight from memory.
            const content = new St.BoxLayout({x_expand: true});
            content.add_child(new St.Icon({
                style_class: 'di-dash-clip-thumb',
                gicon: Gio.BytesIcon.new(item.bytes),
                icon_size: THUMB_SIZE,
            }));
            content.add_child(box);
            main.child = content;
        } else {
            main.child = box;
        }
        main.connect('clicked', () => {
            this._actions.copyClip(item.id);
            row.add_style_pseudo_class('copied');
        });
        const del = new St.Button({
            style_class: 'di-dash-notif-close',
            can_focus: false,
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
        });
        del.connect('clicked', () => this._actions.removeClip(item.id));
        row.add_child(main);
        row.add_child(del);
        return row;
    }
}
