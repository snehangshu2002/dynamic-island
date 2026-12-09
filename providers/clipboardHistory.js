import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

const MAX_ITEMS = 15;
// Anything longer is still recorded, but only this much is kept: the list is for snippets,
// and a huge paste shouldn't sit in the Shell's memory.
const MAX_CHARS = 20000;

// Last copied text snippets, in memory only (never written to disk, never logged).
// Checked against GNOME Shell / Mutter 46: MetaSelection emits 'owner-changed'
// (selection, type, source) whenever any client or the Shell takes the clipboard.
// isExcluded(text) lets the owner veto texts that must not be kept, such as OTP codes.
export class ClipboardHistoryProvider {
    constructor({onUpdate, isExcluded = () => false}) {
        this._onUpdate = onUpdate;
        this._isExcluded = isExcluded;
        this._items = [];   // {id, text, time}
        this._nextId = 1;
        this._serial = 0;
        this._clipboard = St.Clipboard.get_default();
        this._selection = global.display.get_selection();
        this._ownerId = this._selection.connect('owner-changed', (_s, type) => {
            if (type === Meta.SelectionType.SELECTION_CLIPBOARD)
                this._read();
        });
        this._emit();
    }

    get items() {
        return this._items.map(i => ({...i}));
    }

    _read() {
        // Only the newest read counts if several copies land before the first reply.
        const serial = ++this._serial;
        this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
            if (!this._onUpdate || serial !== this._serial)
                return;
            this._record(text);
        });
    }

    _record(text) {
        if (typeof text !== 'string' || text.trim() === '')
            return;
        let excluded = true;
        try {
            excluded = this._isExcluded(text);
        } catch {
            // If the veto check fails, err on the side of not keeping it.
        }
        if (excluded)
            return;
        const kept = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
        // Re-copying a snippet moves it to the top instead of duplicating it.
        this._items = this._items.filter(i => i.text !== kept);
        this._items.unshift({id: `c${this._nextId++}`, text: kept, time: GLib.get_real_time() / 1e6});
        this._items.length = Math.min(this._items.length, MAX_ITEMS);
        this._emit();
    }

    copy(id) {
        const item = this._items.find(i => i.id === id);
        if (item)
            this._clipboard.set_text(St.ClipboardType.CLIPBOARD, item.text);
    }

    remove(id) {
        this._items = this._items.filter(i => i.id !== id);
        this._emit();
    }

    // Also forgets text matching `text` (used when a code is identified after it was kept).
    forget(text) {
        const before = this._items.length;
        this._items = this._items.filter(i => i.text !== text);
        if (this._items.length !== before)
            this._emit();
    }

    clear() {
        this._items = [];
        this._emit();
    }

    _emit() {
        try {
            this._onUpdate?.(this.items);
        } catch (e) {
            // Message only: never the clipboard text.
            console.warn(`dynamic-island: clipboard history consumer failed: ${e.message}`);
        }
    }

    destroy() {
        this._onUpdate = null;
        this._isExcluded = null;
        this._serial++;
        this._selection.disconnect(this._ownerId);
        this._selection = null;
        this._items = [];
        this._clipboard = null;
    }
}
