import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {isCancelled} from '../core/signals.js';

// Image data pasted into the Shelf (a screenshot copied to the clipboard has no file behind
// it) is written to $XDG_CACHE_HOME/notchbar/shelf so the Shelf can hold it like any file.
// All I/O is async. Only the newest KEEP files are kept; older ones are deleted on each save.

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];
export const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const KEEP = 30;
const PREFIX = 'Pasted image ';
const EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/bmp': 'bmp'};

// Creates each missing folder in turn; an existing one is fine.
function ensureDir(dirs, cancellable, cb) {
    if (!dirs.length) {
        cb(null);
        return;
    }
    dirs[0].make_directory_async(GLib.PRIORITY_DEFAULT, cancellable, (d, res) => {
        try {
            d.make_directory_finish(res);
        } catch (e) {
            if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) {
                cb(e);
                return;
            }
        }
        ensureDir(dirs.slice(1), cancellable, cb);
    });
}

function prune(dir, cancellable) {
    dir.enumerate_children_async('standard::name', Gio.FileQueryInfoFlags.NONE,
        GLib.PRIORITY_LOW, cancellable, (d, res) => {
            let en;
            try {
                en = d.enumerate_children_finish(res);
            } catch {
                return;
            }
            en.next_files_async(1000, GLib.PRIORITY_LOW, cancellable, (e, r) => {
                let infos = [];
                try {
                    infos = e.next_files_finish(r);
                } catch {
                    // Prune with whatever was listed; a partial list only keeps a few extra files.
                }
                e.close_async(GLib.PRIORITY_LOW, null, null);
                // Names carry a sortable timestamp, so name order is age order.
                const names = infos.map(i => i.get_name()).filter(n => n.startsWith(PREFIX)).sort();
                for (const name of names.slice(0, Math.max(0, names.length - KEEP)))
                    dir.get_child(name).delete_async(GLib.PRIORITY_LOW, cancellable, (f, rr) => {
                        try {
                            f.delete_finish(rr);
                        } catch {
                            // Already gone, or cancelled; the next save prunes again.
                        }
                    });
            });
        });
}

// cb(uri) with the saved file's URI, or cb(null) if it couldn't be written.
export function savePastedImage(bytes, mime, cancellable, cb) {
    const base = Gio.File.new_for_path(GLib.get_user_cache_dir());
    const app = base.get_child('notchbar');
    const dir = app.get_child('shelf');
    const stamp = GLib.DateTime.new_now_local().format('%Y-%m-%d %H-%M-%S');
    // Milliseconds keep two pastes in the same second apart without breaking the sort.
    const ms = String(Math.floor(GLib.get_real_time() / 1000) % 1000).padStart(3, '0');
    const file = dir.get_child(`${PREFIX}${stamp}.${ms}.${EXT[mime] ?? 'png'}`);
    ensureDir([app, dir], cancellable, err => {
        if (err) {
            if (!isCancelled(err))
                console.warn(`notchbar: could not create the pasted-image folder: ${err.message}`);
            cb(null);
            return;
        }
        file.replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.PRIVATE,
            cancellable, (f, res) => {
                try {
                    f.replace_contents_finish(res);
                } catch (e) {
                    if (!isCancelled(e))
                        console.warn(`notchbar: could not save the pasted image: ${e.message}`);
                    cb(null);
                    return;
                }
                cb(f.get_uri());
                prune(dir, cancellable);
            });
    });
}
