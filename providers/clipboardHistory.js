import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

const MAX_ITEMS = 15;
// Anything longer is still recorded, but only this much is kept: the list is for snippets,
// and a huge paste shouldn't sit in the Shell's memory.
const MAX_CHARS = 20000;
// Images (screenshots, copied pictures) are kept too, but they are big: only the newest few,
// and nothing past this size.
const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const TEXT_TYPES = ['text/plain;charset=utf-8', 'text/plain', 'UTF8_STRING', 'STRING', 'TEXT'];
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];

// Last copied text snippets and images, in memory only (never written to disk, never logged).
// Checked against GNOME Shell / Mutter 46: MetaSelection emits 'owner-changed'
// (selection, type, source) whenever any client or the Shell takes the clipboard.
// isExcluded(text) lets the owner veto texts that must not be kept, such as OTP codes.
export class ClipboardHistoryProvider {
    constructor({onUpdate, isExcluded = () => false}) {
        this._onUpdate = onUpdate;
        this._isExcluded = isExcluded;
        // {id, kind: 'text', text, time} or {id, kind: 'image', bytes, mime, size, hash, time}
        this._items = [];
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
        const types = this._clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD) ?? [];
        // Text wins when both are offered (a spreadsheet cell also offers a picture of itself).
        const image = types.some(t => TEXT_TYPES.includes(t))
            ? null : IMAGE_TYPES.find(t => types.includes(t));
        if (image) {
            this._clipboard.get_content(St.ClipboardType.CLIPBOARD, image, (_c, bytes) => {
                if (this._onUpdate && serial === this._serial)
                    this._recordImage(bytes, image);
            });
            return;
        }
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
        this._push({kind: 'text', text: kept});
        this._emit();
    }

    _recordImage(borrowed, mime) {
        const size = borrowed?.get_size() ?? 0;
        if (size === 0 || size > MAX_IMAGE_BYTES)
            return;
        // The callback's GBytes is transfer-none and St unrefs it once we return, but GJS
        // (1.80, GNOME 46) can keep wrapping the same pointer. Holding on to it led to Shell
        // crashes (double free in g_bytes_unref, use-after-free while the texture cache decoded
        // the thumbnail), so keep a private copy instead.
        const bytes = new GLib.Bytes(borrowed.toArray());
        const hash = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
        this._items = this._items.filter(i => i.hash !== hash);
        this._push({kind: 'image', bytes, mime, size, hash});
        let images = 0;
        this._items = this._items.filter(i => i.kind !== 'image' || ++images <= MAX_IMAGES);
        this._emit();
    }

    _push(item) {
        this._items.unshift({id: `c${this._nextId++}`, ...item, time: GLib.get_real_time() / 1e6});
        this._items.length = Math.min(this._items.length, MAX_ITEMS);
    }

    copy(id) {
        const item = this._items.find(i => i.id === id);
        if (item?.kind === 'image')
            this._clipboard.set_content(St.ClipboardType.CLIPBOARD, item.mime, item.bytes);
        else if (item)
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
