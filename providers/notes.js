import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const SAVE_DELAY_MS = 500;

// Scratchpad text kept in $XDG_DATA_HOME/dynamic-island/scratchpad.txt. All file access is
// async; saves are debounced, and a pending save is flushed on destroy so nothing typed
// right before disable (e.g. screen lock) is lost.
export class NotesProvider {
    constructor({onLoaded}) {
        this._onLoaded = onLoaded;
        this._dir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), 'dynamic-island']));
        this._file = this._dir.get_child('scratchpad.txt');
        this._text = '';
        this._loaded = false;
        this._dirty = false;
        this._saveId = 0;
        this._saving = false;
        this._cancellable = new Gio.Cancellable();
        this._load();
    }

    get text() {
        return this._text;
    }

    get path() {
        return this._file.get_path();
    }

    _load() {
        this._file.load_contents_async(this._cancellable, (file, res) => {
            let text = '';
            try {
                const [, bytes] = file.load_contents_finish(res);
                text = new TextDecoder().decode(bytes);
            } catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
                // A missing file is the normal first run.
            }
            this._loaded = true;
            // Typing that happened before the load finished wins over the file.
            if (!this._dirty)
                this._text = text;
            this._onLoaded?.(this._text);
        });
    }

    setText(text) {
        if (text === this._text)
            return;
        this._text = text;
        this._dirty = true;
        if (this._saveId)
            GLib.source_remove(this._saveId);
        this._saveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SAVE_DELAY_MS, () => {
            this._saveId = 0;
            this._save();
            return GLib.SOURCE_REMOVE;
        });
    }

    _save(cancellable = this._cancellable) {
        if (!this._dirty || this._saving)
            return;
        this._dirty = false;
        this._saving = true;
        const bytes = new GLib.Bytes(new TextEncoder().encode(this._text));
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
                            console.warn(`dynamic-island: saving the scratchpad failed: ${e.message}`);
                        return;
                    }
                    // More typing arrived while this save was running.
                    if (this._dirty && !this._saveId && this._onLoaded)
                        this._save();
                });
        });
    }

    destroy() {
        this._onLoaded = null;
        if (this._saveId) {
            GLib.source_remove(this._saveId);
            this._saveId = 0;
        }
        this._cancellable.cancel();
        // Flush unsaved text with no cancellable, so the write finishes even after disable. An
        // in-flight save was just cancelled, so it counts as unsaved too.
        if (this._dirty || this._saving) {
            this._dirty = true;
            this._saving = false;
            this._save(null);
        }
    }
}
