import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';

import {extractUris} from '../../core/uris.js';
import {ShelfItem} from './shelfItem.js';
import {VERTICAL} from '../../core/compat.js';

export {extractUris};

const MAX_ITEMS = 20;

/**
 * Temporary in-memory File Drop Shelf view (for Dashboard's Shelf tab or standalone).
 * Never copies/modifies files and never talks to D-Bus: everything outside this actor
 * (clipboard, the drop helper, GSConnect) is reached through `actions` callbacks.
 *
 * actions (all optional):
 *   onCountChanged(count), onItemsChanged(uris), onLayoutChanged()
 *   paste(cb(uris)), pick(), copy(uris), sendToPhone(uris)
 */
export class ShelfView {
    constructor(actions = {}) {
        this._actions = actions;
        this._items = new Map();
        this._passthrough = false;
        this._destroyed = false;

        this.actor = new St.BoxLayout({
            style_class: 'di-shelf',
            ...VERTICAL,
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
        this._buildActionBar();
        this.setPhoneAvailable(false);
        this._syncState();
    }

    // Callbacks are wired after construction because the dashboard owns this view.
    setActions(actions) {
        this._actions = {...this._actions, ...actions};
        this._syncActionBar();
    }

    get items() {
        return [...this._items.keys()];
    }

    get count() {
        return this._items.size;
    }

    _pill(label, iconName, onClick, extraClass = '') {
        const box = new St.BoxLayout({style_class: 'di-shelf-pill-content'});
        if (iconName)
            box.add_child(new St.Icon({icon_name: iconName, icon_size: 12, y_align: Clutter.ActorAlign.CENTER}));
        const text = new St.Label({text: label, y_align: Clutter.ActorAlign.CENTER});
        box.add_child(text);
        const btn = new St.Button({
            style_class: `di-shelf-pill ${extraClass}`.trim(),
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: label,
            child: box,
        });
        btn._diLabel = text;
        btn.connect('clicked', onClick);
        return btn;
    }

    _buildHeader() {
        const header = new St.BoxLayout({style_class: 'di-shelf-head', x_expand: true});
        this._title = new St.Label({style_class: 'di-shelf-title', text: 'Drop Shelf', y_align: Clutter.ActorAlign.CENTER});
        this._pasteBtn = this._pill('Paste', 'edit-paste-symbolic', () => this._paste());
        this._pickBtn = this._pill('', 'list-add-symbolic', () => this._actions?.pick?.(), 'di-shelf-pill-icon');
        this._clearBtn = new St.Button({style_class: 'di-shelf-clear', label: 'Clear All', y_align: Clutter.ActorAlign.CENTER});
        this._clearBtn.connect('clicked', () => this.clear());
        header.add_child(this._title);
        header.add_child(new St.Widget({x_expand: true}));
        header.add_child(this._pasteBtn);
        header.add_child(this._pickBtn);
        header.add_child(this._clearBtn);
        this.actor.add_child(header);
    }

    _buildBody() {
        this._empty = new St.BoxLayout({
            style_class: 'di-shelf-empty',
            ...VERTICAL,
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
        this._emptyText = new St.Label({
            style_class: 'di-shelf-empty-text',
            text: 'Drop files on the notch, or Paste / +',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._empty.add_child(this._emptyText);

        this._scroll = new St.ScrollView({
            style_class: 'di-shelf-scroll',
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            visible: false,
        });
        this._list = new St.BoxLayout({style_class: 'di-shelf-list', ...VERTICAL, x_expand: true});
        this._scroll.add_child(this._list);
        this._scroll.connect('notify::allocation', () => this._actions?.onLayoutChanged?.());
        this._list.connect('notify::allocation', () => this._actions?.onLayoutChanged?.());
        const vadj = this._scroll.vadjustment ?? this._scroll.get_vadjustment?.();
        vadj?.connect('notify::value', () => this._actions?.onLayoutChanged?.());
        this.actor.add_child(this._empty);
        this.actor.add_child(this._scroll);
    }

    _buildActionBar() {
        this._actionBar = new St.BoxLayout({style_class: 'di-shelf-actions', x_expand: true});
        this._dragAllBtn = this._pill('Drag All', 'view-paged-symbolic', () => {});
        this._copyAllBtn = this._pill('Copy All', 'edit-copy-symbolic', () => this._actions?.copy?.(this.items));
        this._phoneBtn = this._pill('Send to Phone', 'phone-symbolic', () => this._actions?.sendToPhone?.(this.items));
        this._actionBar.add_child(this._dragAllBtn);
        this._actionBar.add_child(this._copyAllBtn);
        this._actionBar.add_child(this._phoneBtn);
        this.actor.add_child(this._actionBar);
    }

    _paste() {
        this._actions?.paste?.(uris => {
            if (!this._destroyed)
                this.addUris(uris);
        });
    }

    setDragHover(active) {
        if (this._destroyed)
            return;
        if (active) {
            this.actor.add_style_class_name('di-shelf-dragover');
            this._emptyText.text = 'Drop files or links to add to Shelf';
        } else {
            this.actor.remove_style_class_name('di-shelf-dragover');
            this._emptyText.text = 'Drop files on the notch, or Paste / +';
        }
    }

    setPassthrough(on) {
        if (this._destroyed)
            return;
        this._passthrough = Boolean(on);
        this.actor.reactive = !on;
        if (this._scroll)
            this._scroll.reactive = !on;
        if (this._list)
            this._list.reactive = !on;
        if (this._empty)
            this._empty.reactive = !on;
        if (this._dragAllBtn)
            this._dragAllBtn.reactive = !on;
        for (const item of this._items.values())
            item.setPassthrough(on);
    }

    getOverlayLayout() {
        if (this._destroyed || !this.actor.mapped)
            return {visible: false, x: 0, y: 0, width: 0, height: 0, rows: []};

        if (this._items.size === 0) {
            const [ax, ay] = this.actor.get_transformed_position();
            const [aw, ah] = this.actor.get_transformed_size();
            return {
                visible: aw >= 4 && ah >= 4,
                x: Math.round(ax),
                y: Math.round(ay),
                width: Math.max(1, Math.round(aw)),
                height: Math.max(1, Math.round(ah)),
                rows: [],
            };
        }

        const [sx, sy] = this._scroll.get_transformed_position();
        const [sw, sh] = this._scroll.get_transformed_size();
        const rawRows = [];
        for (const item of this._items.values()) {
            const [rx, ry] = item.main.get_transformed_position();
            const [rw, rh] = item.main.get_transformed_size();
            const top = Math.max(sy, ry);
            const bottom = Math.min(sy + sh, ry + rh);
            if (bottom - top >= 4 && rw >= 4) {
                rawRows.push({
                    uris: [item.uri],
                    name: item.name,
                    x: Math.round(rx),
                    y: Math.round(top),
                    width: Math.round(rw),
                    height: Math.round(bottom - top),
                });
            }
        }
        if (this._dragAllBtn?.visible && this._dragAllBtn.mapped) {
            const [dx, dy] = this._dragAllBtn.get_transformed_position();
            const [dw, dh] = this._dragAllBtn.get_transformed_size();
            if (dw >= 4 && dh >= 4) {
                rawRows.push({
                    uris: this.items,
                    name: `${this._items.size} items`,
                    x: Math.round(dx),
                    y: Math.round(dy),
                    width: Math.round(dw),
                    height: Math.round(dh),
                });
            }
        }

        const layoutX = Math.round(sx);
        const layoutY = Math.round(sy);
        const maxRight = rawRows.reduce((m, r) => Math.max(m, r.x + r.width), Math.round(sx + sw));
        const maxBottom = rawRows.reduce((m, r) => Math.max(m, r.y + r.height), Math.round(sy + sh));
        const rows = rawRows.map(r => ({
            uris: r.uris,
            name: r.name,
            x: r.x - layoutX,
            y: r.y - layoutY,
            width: r.width,
            height: r.height,
        }));
        return {
            visible: true,
            x: layoutX,
            y: layoutY,
            width: Math.max(1, maxRight - layoutX),
            height: Math.max(1, maxBottom - layoutY),
            rows,
        };
    }

    setPhoneAvailable(available) {
        if (this._destroyed)
            return;
        this._phoneAvailable = available;
        this._syncActionBar();
    }

    _syncActionBar() {
        const any = this._items.size > 0;
        this._actionBar.visible = any;
        this._dragAllBtn.visible = this._items.size > 1;
        this._copyAllBtn.visible = Boolean(this._actions?.copy);
        // Hidden, not greyed: no GSConnect means the feature quietly isn't there.
        this._phoneBtn.visible = this._phoneAvailable && Boolean(this._actions?.sendToPhone) &&
            this.items.some(u => u.startsWith('file://'));
        this._pasteBtn.visible = Boolean(this._actions?.paste);
        this._pickBtn.visible = Boolean(this._actions?.pick);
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
            const item = new ShelfItem(uri, {
                copy: u => this._actions?.copy?.([u]),
                remove: u => this.remove(u),
            });
            item.setPassthrough(this._passthrough);
            this._items.set(uri, item);
            this._list.add_child(item.row);
            added++;
        }
        if (added > 0)
            this._syncState(true);
        return added;
    }

    remove(uri) {
        const item = this._items.get(uri);
        if (!item)
            return false;
        item.cancel();
        this._items.delete(uri);
        item.row.destroy();
        this._syncState(true);
        return true;
    }

    clear() {
        const had = this._items.size > 0;
        for (const item of this._items.values())
            item.cancel();
        this._items.clear();
        this._list.destroy_all_children();
        this._syncState(had);
    }

    handleDragOver(source, _actor, _x, _y, _time) {
        if (this._destroyed)
            return DND.DragMotionResult.NO_DROP;
        if (extractUris(source).length > 0) {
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

    _syncState(changed = false) {
        const count = this._items.size;
        const any = count > 0;
        this._empty.visible = !any;
        this._scroll.visible = any;
        this._clearBtn.reactive = any;
        this._clearBtn.opacity = any ? 255 : 90;
        this._title.text = any ? `Drop Shelf · ${count}` : 'Drop Shelf';
        this._syncActionBar();
        this._actions?.onCountChanged?.(count);
        if (changed)
            this._actions?.onItemsChanged?.(this.items);
    }

    destroy() {
        if (this._destroyed)
            return;
        // Don't announce the teardown clear to D-Bus listeners.
        this._actions = null;
        for (const item of this._items.values())
            item.cancel();
        this._items.clear();
        this._destroyed = true;
        this.actor._delegate = null;
        this.actor.destroy();
    }
}
