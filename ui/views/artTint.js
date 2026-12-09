import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';

const SAMPLE_SIZE = 16;

// Average colour of the pixels that carry colour. Near-black, near-white and grey pixels are
// skipped so a cover with a big white border still tints by its artwork, not by grey.
export function averageColor(pixbuf) {
    const pixels = pixbuf.get_pixels();
    const channels = pixbuf.get_n_channels();
    const stride = pixbuf.get_rowstride();
    const hasAlpha = pixbuf.get_has_alpha();
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = 0; y < pixbuf.get_height(); y++) {
        for (let x = 0; x < pixbuf.get_width(); x++) {
            const i = y * stride + x * channels;
            if (hasAlpha && pixels[i + 3] < 128)
                continue;
            const pr = pixels[i], pg = pixels[i + 1], pb = pixels[i + 2];
            const max = Math.max(pr, pg, pb), min = Math.min(pr, pg, pb);
            if (max < 40 || min > 225 || max - min < 24)
                continue;
            r += pr;
            g += pg;
            b += pb;
            n++;
        }
    }
    if (n === 0)
        return null;
    return boost([r / n, g / n, b / n]);
}

// Averages come out muddy; push each channel away from the grey mean so the tint reads as a colour.
function boost(rgb) {
    const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
    return rgb.map(c => Math.round(Math.min(255, Math.max(0, mean + (c - mean) * 1.4))));
}

// Loads local cover art off the main loop and reports its accent colour (or null).
// Remote art is never fetched: the extension makes no network calls on its own.
export class ArtTint {
    constructor() {
        this._cancellable = null;
    }

    load(artUrl, callback) {
        this.cancel();
        if (!artUrl?.startsWith('file://')) {
            callback(null);
            return;
        }
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        const done = color => {
            if (cancellable.is_cancelled())
                return;
            this._cancellable = null;
            callback(color);
        };

        Gio.File.new_for_uri(artUrl).read_async(0, cancellable, (file, res) => {
            let stream;
            try {
                stream = file.read_finish(res);
            } catch {
                done(null);
                return;
            }
            GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
                stream, SAMPLE_SIZE, SAMPLE_SIZE, false, cancellable, (_s, res2) => {
                    let color = null;
                    try {
                        color = averageColor(GdkPixbuf.Pixbuf.new_from_stream_finish(res2));
                    } catch {
                        // Unreadable or cancelled: no tint.
                    }
                    stream.close_async(0, null, null);
                    done(color);
                });
        });
    }

    cancel() {
        this._cancellable?.cancel();
        this._cancellable = null;
    }
}
