import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';

const MAX_ITEMS = 20;
const FALLBACK_ICON = 'text-x-generic-symbolic';

function normalizeUri(raw) {
    if (typeof raw !== 'string')
        return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#'))
        return null;
    if (trimmed.startsWith('/'))
        return Gio.File.new_for_path(trimmed).get_uri();
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : null;
}

function splitUriLines(text) {
    return typeof text === 'string' ? text.split(/\r?\n/).map(normalizeUri).filter(Boolean) : [];
}

/** Extracts normalized URIs from GNOME Shell / GTK / plain DND payloads. */
export function extractUris(source, depth = 0) {
    if (!source || depth > 2)
        return [];
    if (typeof source === 'string')
        return splitUriLines(source);
    if (Array.isArray(source))
        return source.flatMap(s => extractUris(s, depth + 1));
    if (typeof source.get_uris === 'function') {
        try { return extractUris(source.get_uris(), depth + 1); } catch { return []; }
    }
    if (source.uris !== undefined)
        return extractUris(source.uris, depth + 1);
    if (typeof source.uri === 'string')
        return extractUris(source.uri, depth + 1);
    if (typeof source.file?.get_uri === 'function')
        return extractUris(source.file.get_uri(), depth + 1);
    if (typeof source.get_text === 'function') {
        try { return splitUriLines(source.get_text()); } catch { return []; }
    }
    if (typeof source.get_data === 'function') {
        try {
            const data = source.get_data();
            return splitUriLines(typeof data === 'string' ? data : new TextDecoder().decode(data));
        } catch { return []; }
    }
    return source._dragActor ? extractUris(source._dragActor, depth + 1) : [];
}

function fallbackName(uri) {
    try {
        const base = Gio.File.new_for_uri(uri).get_basename();
        if (base)
            return base;
    } catch {}
    const part = uri.split('/').pop() || uri;
    return GLib.uri_unescape_string(part, null) || part;
}

/**
 * Temporary in-memory File Drop Shelf view (for Dashboard's Shelf tab or standalone).
 * Never copies/modifies files and never talks to D-Bus.
 */
export class ShelfView {
    constructor(actions = {}) {
        this._actions = actions;
        this._items = new Map();
        this._destroyed = false;

        this.actor = new St.BoxLayout({
            style_class: 'di-shelf',
            vertical: true,
            reactive: true,
            x_expand: true,
            y_expand: true,
        });
        this.actor._delegate = this;
        this.actor.connect('leave-event', () => {
            this.actor.remove_style_class_name('di-shelf-dragover');
            return Clutter.EVENT_PROPAGATE;
        });

        this._buildHeader();
        this._buildBody();
        this._syncState();
    }

    get items() {
        return [...this._items.keys()];
    }

    get count() {
        return this._items.size;
    }

    _buildHeader() {
        const header = new St.BoxLayout({style_class: 'di-shelf-head', x_expand: true});
        this._title = new St.Label({style_class: 'di-shelf-title', text: 'Drop Shelf', y_align: Clutter.ActorAlign.CENTER});
        this._clearBtn = new St.Button({style_class: 'di-shelf-clear', label: 'Clear All', y_align: Clutter.ActorAlign.CENTER});
        this._clearBtn.connect('clicked', () => this.clear());
        header.add_child(this._title);
        header.add_child(new St.Widget({x_expand: true}));
        header.add_child(this._clearBtn);
        this.actor.add_child(header);
    }

    _buildBody() {
        this._empty = new St.BoxLayout({
            style_class: 'di-shelf-empty',
            vertical: true,
            x_expand: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._empty.add_child(new St.Icon({
            style_class: 'di-shelf-empty-icon',
            icon_name: 'folder-download-symbolic',
            icon_size: 28,
            x_align: Clutter.ActorAlign.CENTER,
        }));
        this._empty.add_child(new St.Label({
            style_class: 'di-shelf-empty-text',
            text: 'Drop files here to hold them temporarily',
            x_align: Clutter.ActorAlign.CENTER,
        }));

        this._scroll = new St.ScrollView({
            style_class: 'di-shelf-scroll',
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            visible: false,
        });
        this._list = new St.BoxLayout({style_class: 'di-shelf-list', vertical: true, x_expand: true});
        this._scroll.add_child(this._list);
        this.actor.add_child(this._empty);
        this.actor.add_child(this._scroll);
    }

    addUris(uris) {
        if (this._destroyed)
            return 0;
        let added = 0;
        for (const uri of extractUris(uris)) {
            if (this._items.size >= MAX_ITEMS)
                break;
            if (this._items.has(uri))
                continue;
            const entry = this._createItem(uri);
            this._items.set(uri, entry);
            this._list.add_child(entry.row);
            this._queryFileInfo(uri, entry);
            added++;
        }
        if (added > 0)
            this._syncState();
        return added;
    }

    _createItem(uri) {
        const row = new St.BoxLayout({style_class: 'di-shelf-item', x_expand: true});
        const main = new St.Button({style_class: 'di-shelf-item-main', x_expand: true});
        const content = new St.BoxLayout({style_class: 'di-shelf-item-content', x_expand: true});
        const icon = new St.Icon({style_class: 'di-shelf-item-icon', icon_name: FALLBACK_ICON, icon_size: 20, y_align: Clutter.ActorAlign.CENTER});
        const label = new St.Label({style_class: 'di-shelf-item-name', text: fallbackName(uri), x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        content.add_child(icon);
        content.add_child(label);
        main.set_child(content);
        main.connect('clicked', () => {
            try { Gio.AppInfo.launch_default_for_uri(uri, null); } catch (e) {
                console.warn(`dynamic-island: open shelf item failed: ${e.message}`);
            }
        });

        const iconBtn = (styleClass, iconName, onClick) => {
            const btn = new St.Button({
                style_class: styleClass,
                y_align: Clutter.ActorAlign.CENTER,
                child: new St.Icon({icon_name: iconName, icon_size: 14}),
            });
            btn.connect('clicked', onClick);
            return btn;
        };

        const copyBtn = iconBtn('di-shelf-item-btn', 'edit-copy-symbolic', () => {
            let text = uri;
            try { text = Gio.File.new_for_uri(uri).get_path() ?? uri; } catch {}
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
        });
        const removeBtn = iconBtn('di-shelf-item-close', 'window-close-symbolic', () => this.remove(uri));

        row.add_child(main);
        row.add_child(copyBtn);
        row.add_child(removeBtn);
        return {row, icon, label, cancellable: new Gio.Cancellable()};
    }

    _queryFileInfo(uri, entry) {
        let file;
        try { file = Gio.File.new_for_uri(uri); } catch { return; }
        file.query_info_async('standard::icon,standard::display-name', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, entry.cancellable, (f, res) => {
                let info;
                try {
                    info = f.query_info_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.debug(`dynamic-island: shelf info failed: ${e.message}`);
                    return;
                }
                if (this._destroyed || this._items.get(uri) !== entry)
                    return;
                const gicon = info.get_icon();
                if (gicon)
                    entry.icon.gicon = gicon;
                const displayName = info.get_display_name();
                if (displayName)
                    entry.label.text = displayName;
            });
    }

    remove(uri) {
        const entry = this._items.get(uri);
        if (!entry)
            return false;
        entry.cancellable?.cancel();
        entry.cancellable = null;
        this._items.delete(uri);
        entry.row.destroy();
        this._syncState();
        return true;
    }

    clear() {
        for (const entry of this._items.values()) {
            entry.cancellable?.cancel();
            entry.cancellable = null;
        }
        this._items.clear();
        this._list.destroy_all_children();
        this._syncState();
    }

    handleDragOver(source, _actor, _x, _y, _time) {
        if (this._destroyed)
            return DND.DragMotionResult.NO_DROP;
        if (extractUris(source).length > 0 || source?._dragActor) {
            this.actor.add_style_class_name('di-shelf-dragover');
            return DND.DragMotionResult.COPY_DROP;
        }
        return DND.DragMotionResult.CONTINUE;
    }

    acceptDrop(source, _actor, _x, _y, _time) {
        this.actor.remove_style_class_name('di-shelf-dragover');
        if (this._destroyed)
            return false;
        const uris = extractUris(source);
        if (uris.length === 0)
            return false;
        this.addUris(uris);
        return true;
    }

    _syncState() {
        const count = this._items.size;
        const any = count > 0;
        this._empty.visible = !any;
        this._scroll.visible = any;
        this._clearBtn.reactive = any;
        this._clearBtn.opacity = any ? 255 : 90;
        this._title.text = any ? `Drop Shelf · ${count}` : 'Drop Shelf';
        this._actions?.onCountChanged?.(count);
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        this.actor._delegate = null;
        this.clear();
        this._actions = null;
        this.actor.destroy();
    }
}
