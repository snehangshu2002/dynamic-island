import GLib from 'gi://GLib';

import {DataFile} from '../core/dataFile.js';

// Limits: a title that long is not a reminder, and a list that
// big stops being glanceable.
const MAX_TEXT = 200;
const MAX_ITEMS = 200;

// To-do list kept in $XDG_DATA_HOME/dynamic-island/todo.json as {version, items:[{id, text,
// done, created}]}. All file access is async and saves are debounced. A completed item is
// deleted (tick, strike, linger, leave, gone) rather than archived, so finished
// text does not pile up on disk. Item text is never logged.
export class TodoProvider {
    // onChanged(items) runs after the load and after every change.
    constructor({onChanged}) {
        this._onChanged = onChanged;
        this._items = [];
        this._nextId = 1;
        this._loaded = false;
        this._file = new DataFile('todo.json', {
            delayMs: 400,
            label: 'the to-do list',
            serialize: () => JSON.stringify({version: 1, items: this._items}),
            // Never write before the stored list was read: that would replace it with a stub.
            canSave: () => this._loaded,
        });
        this._file.load(text => this._onLoad(text));
    }

    get items() {
        return this._items.map(item => ({...item}));
    }

    _onLoad(text) {
        const loaded = text === null ? [] : this._parse(text);
        this._loaded = true;
        // Edits made before the load finished stay; the stored items come first.
        const early = this._items;
        this._items = [...loaded, ...early];
        this._nextId = this._items.reduce((n, item) => Math.max(n, item.id + 1), this._nextId);
        if (early.length)
            this._touch();
        else
            this._emit();
    }

    // Tolerates a hand-edited or damaged file: bad entries are skipped, never thrown on.
    _parse(text) {
        let data;
        try {
            data = JSON.parse(text);
        } catch {
            return [];
        }
        const seen = new Set();
        const out = [];
        for (const raw of Array.isArray(data?.items) ? data.items : []) {
            if (!Number.isInteger(raw?.id) || seen.has(raw.id) || typeof raw.text !== 'string' || raw.done === true)
                continue;
            seen.add(raw.id);
            out.push({id: raw.id, text: raw.text.slice(0, MAX_TEXT), done: false,
                created: Number.isFinite(raw.created) ? raw.created : 0});
        }
        return out.slice(0, MAX_ITEMS);
    }

    // Returns the new id, or 0 when the text is empty, too long or the list is full.
    add(text) {
        const clean = String(text ?? '').trim();
        if (!clean || [...clean].length > MAX_TEXT || this._items.length >= MAX_ITEMS)
            return 0;
        const id = this._nextId++;
        this._items.push({id, text: clean, done: false, created: Math.floor(GLib.get_real_time() / 1e6)});
        this._touch();
        return id;
    }

    rename(id, text) {
        const clean = String(text ?? '').trim();
        const item = this._items.find(i => i.id === id);
        if (!item || !clean || [...clean].length > MAX_TEXT || item.text === clean)
            return;
        item.text = clean;
        this._touch();
    }

    // Completing deletes the item; un-completing an item that is already gone is a no-op.
    setDone(id, done) {
        if (done)
            this.remove(id);
    }

    remove(id) {
        const before = this._items.length;
        this._items = this._items.filter(i => i.id !== id);
        if (this._items.length !== before)
            this._touch();
    }

    _emit() {
        this._onChanged?.(this.items);
    }

    _touch() {
        this._file.touch();
        this._emit();
    }

    destroy() {
        this._onChanged = null;
        this._file.destroy();
    }
}
