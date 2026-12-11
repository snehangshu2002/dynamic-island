import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const SAVE_DELAY_MS = 400;
// Same limits Isle's daemon enforces: a title that long is not a reminder, and a list that
// big stops being glanceable.
export const MAX_TEXT = 200;
export const MAX_ITEMS = 200;

// To-do list kept in $XDG_DATA_HOME/dynamic-island/todo.json as {version, items:[{id, text,
// done, created}]}. All file access is async and saves are debounced. A completed item is
// deleted (Isle-like: tick, strike, linger, leave, gone) rather than archived, so finished
// text does not pile up on disk. Item text is never logged.
export class TodoProvider {
    // onChanged(items) runs after the load and after every change.
    constructor({onChanged}) {
        this._onChanged = onChanged;
        this._dir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), 'dynamic-island']));
        this._file = this._dir.get_child('todo.json');
        this._items = [];
        this._nextId = 1;
        this._dirty = false;
        this._saveId = 0;
        this._saving = false;
        this._loaded = false;
        this._cancellable = new Gio.Cancellable();
        this._load();
    }

    get items() {
        return this._items.map(item => ({...item}));
    }

    _load() {
        this._file.load_contents_async(this._cancellable, (file, res) => {
            let loaded = [];
            try {
                const [, bytes] = file.load_contents_finish(res);
                loaded = this._parse(new TextDecoder().decode(bytes));
            } catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
                // A missing file is the normal first run.
            }
            this._loaded = true;
            // Edits made before the load finished stay; the stored items come first.
            const early = this._items;
            this._items = [...loaded, ...early];
            this._nextId = this._items.reduce((n, item) => Math.max(n, item.id + 1), this._nextId);
            if (early.length)
                this._touch();
            else
                this._emit();
        });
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
        this._dirty = true;
        this._emit();
        if (this._saveId)
            GLib.source_remove(this._saveId);
        this._saveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SAVE_DELAY_MS, () => {
            this._saveId = 0;
            this._save();
            return GLib.SOURCE_REMOVE;
        });
    }

    _save(cancellable = this._cancellable) {
        // Never write before the stored list was read: that would replace it with a stub.
        if (!this._dirty || this._saving || !this._loaded)
            return;
        this._dirty = false;
        this._saving = true;
        const json = JSON.stringify({version: 1, items: this._items});
        const bytes = new GLib.Bytes(new TextEncoder().encode(json));
        this._dir.make_directory_async(GLib.PRIORITY_DEFAULT, cancellable, (dir, res) => {
            try {
                dir.make_directory_finish(res);
            } catch {
                // Usually EXISTS; a real failure shows up in the write below.
            }
            this._file.replace_contents_bytes_async(bytes, null, false,
                Gio.FileCreateFlags.REPLACE_DESTINATION, cancellable, (file, res2) => {
                    this._saving = false;
                    try {
                        file.replace_contents_finish(res2);
                    } catch (e) {
                        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                            console.warn(`dynamic-island: saving the to-do list failed: ${e.message}`);
                        return;
                    }
                    // More edits arrived while this save was running.
                    if (this._dirty && !this._saveId && this._onChanged)
                        this._save();
                });
        });
    }

    destroy() {
        this._onChanged = null;
        if (this._saveId) {
            GLib.source_remove(this._saveId);
            this._saveId = 0;
        }
        this._cancellable.cancel();
        // Flush with no cancellable so the write finishes even after disable (screen lock). A
        // save that was in flight was just cancelled, so it counts as unsaved too.
        if (this._dirty || this._saving) {
            this._dirty = true;
            this._saving = false;
            this._save(null);
        }
    }
}
