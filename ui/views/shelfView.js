import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';

import {extractUris} from '../../core/uris.js';
import {ShelfItem} from './shelfItem.js';

export {extractUris};

const MAX_ITEMS = 20;

/**
 * Temporary in-memory File Drop Shelf view (for Dashboard's Shelf tab or standalone).
 * Never copies/modifies files and never talks to D-Bus: everything outside this actor
 * (clipboard, the drop helper, GSConnect) is reached through `actions` callbacks.
 *
 * actions (all optional):
 *   onCountChanged(count), onItemsChanged(uris)
 *   paste(cb(uris)), pick(), toggleDropMode(), copy(uris), sendToPhone(uris)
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
        this._buildActionBar();
        this.setDropModeActive(false);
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
        this._dropModeBtn = this._pill('Drop / Drag Mode', 'object-flip-vertical-symbolic',
            () => this._actions?.toggleDropMode?.());
        this._clearBtn = new St.Button({style_class: 'di-shelf-clear', label: 'Clear All', y_align: Clutter.ActorAlign.CENTER});
        this._clearBtn.connect('clicked', () => this.clear());
        header.add_child(this._title);
        header.add_child(new St.Widget({x_expand: true}));
        header.add_child(this._pasteBtn);
        header.add_child(this._pickBtn);
        header.add_child(this._dropModeBtn);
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
        this._emptyText = new St.Label({
            style_class: 'di-shelf-empty-text',
            text: 'Use Drop / Drag Mode to drop files from other apps, or Paste',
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
        this._list = new St.BoxLayout({style_class: 'di-shelf-list', vertical: true, x_expand: true});
        this._scroll.add_child(this._list);
        this.actor.add_child(this._empty);
        this.actor.add_child(this._scroll);
    }

    _buildActionBar() {
        this._actionBar = new St.BoxLayout({style_class: 'di-shelf-actions', x_expand: true});
        this._copyAllBtn = this._pill('Copy All', 'edit-copy-symbolic', () => this._actions?.copy?.(this.items));
        this._phoneBtn = this._pill('Send to Phone', 'phone-symbolic', () => this._actions?.sendToPhone?.(this.items));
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

    setDropModeActive(active) {
        if (this._destroyed)
            return;
        this._dropModeActive = active;
        this._dropModeBtn._diLabel.text = active ? 'Close Drop Mode' : 'Drop / Drag Mode';
        if (active)
            this._dropModeBtn.add_style_class_name('di-shelf-pill-active');
        else
            this._dropModeBtn.remove_style_class_name('di-shelf-pill-active');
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
        this._copyAllBtn.visible = Boolean(this._actions?.copy);
        // Hidden, not greyed: no GSConnect means the feature quietly isn't there.
        this._phoneBtn.visible = this._phoneAvailable && Boolean(this._actions?.sendToPhone) &&
            this.items.some(u => u.startsWith('file://'));
        this._pasteBtn.visible = Boolean(this._actions?.paste);
        this._pickBtn.visible = Boolean(this._actions?.pick);
        this._dropModeBtn.visible = Boolean(this._actions?.toggleDropMode);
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
