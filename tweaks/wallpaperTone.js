import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const SAMPLE_WIDTH = 160;
const DEBOUNCE_MS = 400;
// Rec. 709 luma on gamma-encoded values, 0–1. Above this, white icons lose contrast.
const LIGHT_THRESHOLD = 0.6;

const BG_KEYS = ['picture-uri', 'picture-uri-dark', 'picture-options', 'primary-color'];

const luma = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

function parseHexLuma(hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex ?? '');
    if (!m)
        return null;
    return luma(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16));
}

// Average luma of the wallpaper rows that sit under the top bar. With 'zoom' (GNOME's default)
// the image is scaled to cover the monitor and cropped evenly, so the crop offset is worked
// out; other modes are close enough with the image's top rows.
function stripLuma(pixbuf, mode) {
    const w = pixbuf.get_width(), h = pixbuf.get_height();
    const mon = Main.layoutManager.primaryMonitor;
    const monW = mon?.width || 1920, monH = mon?.height || 1080;
    const barH = Math.max(Main.panel?.height || 32, 1);

    let y0 = 0, y1 = Math.max(1, Math.round(h * barH / monH));
    if (mode === 'zoom') {
        const scale = Math.max(monW / w, monH / h); // image px -> screen px
        y0 = Math.max(0, Math.floor((h * scale - monH) / 2 / scale));
        y1 = Math.min(h, y0 + Math.max(1, Math.ceil(barH / scale)));
    }

    const pixels = pixbuf.get_pixels();
    const channels = pixbuf.get_n_channels();
    const stride = pixbuf.get_rowstride();
    let sum = 0, n = 0;
    for (let y = y0; y < y1; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * stride + x * channels;
            sum += luma(pixels[i], pixels[i + 1], pixels[i + 2]);
            n++;
        }
    }
    return n ? sum / n : null;
}

// Tells whether the wallpaper under the top bar is light, so a transparent bar can switch to
// dark icons. Decoding runs off the main loop; the wallpaper file is watched because tools that
// set a wallpaper often overwrite the same path (e.g. ~/.config/background) without changing
// the URI.
export class WallpaperTone {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._light = false;
        this._bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._ids = [
            ...BG_KEYS.map(k => this._bg.connect(`changed::${k}`, () => this._queue())),
        ];
        this._ifaceId = this._iface.connect('changed::color-scheme', () => this._queue());
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._queue());
        this._fileMonitor = null;
        this._watchedUri = null;
        this._cancellable = null;
        this._timeoutId = 0;
        this._measure();
    }

    get light() {
        return this._light;
    }

    _uri() {
        const dark = this._iface.get_string('color-scheme') === 'prefer-dark';
        const uri = this._bg.get_string(dark ? 'picture-uri-dark' : 'picture-uri');
        return uri || this._bg.get_string('picture-uri');
    }

    _queue() {
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DEBOUNCE_MS, () => {
            this._timeoutId = 0;
            this._measure();
            return GLib.SOURCE_REMOVE;
        });
    }

    _watch(uri) {
        if (uri === this._watchedUri)
            return;
        this._fileMonitor?.cancel();
        this._fileMonitor = null;
        this._watchedUri = uri;
        if (!uri?.startsWith('file://'))
            return;
        try {
            this._fileMonitor = Gio.File.new_for_uri(uri).monitor_file(Gio.FileMonitorFlags.NONE, null);
            this._fileMonitor.connect('changed', (_m, _f, _o, event) => {
                if (event === Gio.FileMonitorEvent.CHANGES_DONE_HINT ||
                    event === Gio.FileMonitorEvent.CREATED)
                    this._queue();
            });
        } catch {
            this._fileMonitor = null;
        }
    }

    _set(light) {
        if (light === this._light)
            return;
        this._light = light;
        this._onChanged?.(light);
    }

    _fallback() {
        const l = parseHexLuma(this._bg.get_string('primary-color'));
        this._set(l !== null && l > LIGHT_THRESHOLD);
    }

    _measure() {
        this._cancellable?.cancel();
        const mode = this._bg.get_string('picture-options');
        const uri = this._uri();
        this._watch(uri);
        if (mode === 'none' || !uri?.startsWith('file://')) {
            this._fallback();
            return;
        }

        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        Gio.File.new_for_uri(uri).read_async(GLib.PRIORITY_LOW, cancellable, (file, res) => {
            let stream;
            try {
                stream = file.read_finish(res);
            } catch {
                if (!cancellable.is_cancelled())
                    this._fallback();
                return;
            }
            // SVG/XML slideshows fail to decode here and fall back to the plain colour.
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
                stream, SAMPLE_WIDTH, -1, true, cancellable, (_s, res2) => {
                    let l = null;
                    try {
                        l = stripLuma(GdkPixbuf.Pixbuf.new_from_stream_finish(res2), mode);
                    } catch {
                        // Unreadable or cancelled.
                    }
                    stream.close_async(GLib.PRIORITY_LOW, null, null);
                    if (cancellable.is_cancelled() || !this._bg)
                        return;
                    this._cancellable = null;
                    if (l === null)
                        this._fallback();
                    else
                        this._set(l > LIGHT_THRESHOLD);
                });
        });
    }

    destroy() {
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = 0;
        }
        this._fileMonitor?.cancel();
        this._fileMonitor = null;
        this._ids.forEach(id => this._bg.disconnect(id));
        this._ids = [];
        this._iface.disconnect(this._ifaceId);
        Main.layoutManager.disconnect(this._monitorsId);
        this._bg = null;
        this._iface = null;
        this._onChanged = null;
    }
}
