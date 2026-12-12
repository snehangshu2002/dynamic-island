import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {isCancelled} from './signals.js';

// One small file in $XDG_DATA_HOME/dynamic-island: read once, rewritten after a delay. All I/O is
// async. destroy() writes any unsaved change with no cancellable so the write outlives disable
// (e.g. a screen lock).
export class DataFile {
    // serialize() returns the text to write. canSave() lets the owner hold writes back, for
    // example until the stored data was read. label names the file in the warning on a failed save.
    constructor(name, {delayMs, label, serialize, canSave = () => true}) {
        this._dir = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(), 'dynamic-island']));
        this._file = this._dir.get_child(name);
        this._delayMs = delayMs;
        this._label = label;
        this._serialize = serialize;
        this._canSave = canSave;
        this._dirty = false;
        this._saving = false;
        this._saveId = 0;
        this._cancellable = new Gio.Cancellable();
    }

    get dirty() {
        return this._dirty;
    }

    // onText(text) runs when the read ends; text is null if the file is missing or unreadable.
    load(onText) {
        this._file.load_contents_async(this._cancellable, (file, res) => {
            let text = null;
            try {
                const [, bytes] = file.load_contents_finish(res);
                text = new TextDecoder().decode(bytes);
            } catch (e) {
                if (isCancelled(e))
                    return;
                // A missing file is the normal first run.
            }
            onText(text);
        });
    }

    touch() {
        this._dirty = true;
        if (this._saveId)
            GLib.source_remove(this._saveId);
        this._saveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._delayMs, () => {
            this._saveId = 0;
            this._save();
            return GLib.SOURCE_REMOVE;
        });
    }

    _save(cancellable = this._cancellable) {
        if (!this._dirty || this._saving || !this._canSave())
            return;
        this._dirty = false;
        this._saving = true;
        const bytes = new GLib.Bytes(new TextEncoder().encode(this._serialize()));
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
                        if (!isCancelled(e))
                            console.warn(`notchbar: saving ${this._label} failed: ${e.message}`);
                        return;
                    }
                    // Changes arrived while this save was running.
                    if (this._dirty && !this._saveId && !this._cancellable.is_cancelled())
                        this._save();
                });
        });
    }

    destroy() {
        if (this._saveId) {
            GLib.source_remove(this._saveId);
            this._saveId = 0;
        }
        this._cancellable.cancel();
        // A save cancelled in flight counts as unsaved too.
        if (this._dirty || this._saving) {
            this._dirty = true;
            this._saving = false;
            this._save(null);
        }
    }
}
