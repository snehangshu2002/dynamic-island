import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from '../core/signals.js';

const EAR_SIZE = 14;
const MIN_EAR_SIZE = 4;
const FADE_MS = 250;
// Each ear reaches this far into the island. Butting edges leave a 1px seam (the expanded
// island's hairline side border, or wallpaper when the island sits at a fractional x).
const OVERLAP = 1;

/**
 * Draws two concave black corners (up to 14x14) flanking the island in macOS notch mode,
 * blending the island seamlessly into the top edge of the monitor.
 *
 * An ear's lower tip must land on the straight part of the island's side. Below that the
 * island's bottom corner already curves inward, and a tip landing there leaves a sharp step
 * (a 26px top bar with an 18px corner has only 8px of straight side). So an ear is never
 * taller than the island's height minus its bottom radius.
 */
export class NotchEars {
    constructor(island) {
        this._island = island;
        this._enabled = false;
        this._barSolid = false;
        this._signals = new SignalTracker();
        this._batching = false;

        this._left = this._createEar(true);
        this._right = this._createEar(false);

        // Scale too: the press feedback shrinks the island, and ears left at the old size
        // came apart from its top corners.
        for (const prop of ['x', 'y', 'width', 'height', 'opacity', 'visible', 'translation-y',
            'scale-x', 'scale-y', 'pivot-point'])
            this._signals.connect(island, `notify::${prop}`, () => this._onIslandChanged());
        // The corner radius comes from CSS (:notch / :expanded), so restyling resizes the ears.
        this._signals.connect(island, 'style-changed', () => this._onIslandChanged());
    }

    _onIslandChanged() {
        if (!this._batching)
            this.sync();
    }

    // The morph moves the island every frame, which fires several notifies; sync once at the end.
    batch(fn) {
        this._batching = true;
        fn();
        this._batching = false;
        this.sync();
    }

    _createEar(isLeft) {
        const area = new St.DrawingArea({
            style_class: 'di-notch-ear',
            width: EAR_SIZE + OVERLAP,
            height: EAR_SIZE,
            reactive: false,
            visible: false,
        });
        area.connect('repaint', () => this._drawEar(area, isLeft));
        Main.layoutManager.addTopChrome(area, {
            affectsStruts: false,
            trackFullscreen: true,
        });
        return area;
    }

    _drawEar(area, isLeft) {
        const cr = area.get_context();
        try {
            const s = area.height;
            const w = area.width;
            if (isLeft) {
                cr.moveTo(0, 0);
                cr.lineTo(w, 0);
                cr.lineTo(w, s);
                cr.lineTo(s, s);
                cr.arcNegative(0, s, s, 0, -Math.PI / 2);
            } else {
                cr.moveTo(0, 0);
                cr.lineTo(w, 0);
                cr.arcNegative(w, s, s, -Math.PI / 2, Math.PI);
                cr.lineTo(0, s);
            }
            cr.closePath();
            cr.setSourceRGB(0, 0, 0);
            cr.fill();
        } finally {
            cr.$dispose();
        }
    }

    setEnabled(enabled) {
        const next = Boolean(enabled);
        if (this._enabled === next)
            return;
        this._enabled = next;
        this.sync();
    }

    setBarSolid(solid) {
        const next = Boolean(solid);
        if (this._barSolid === next || !this._island)
            return;
        const wasShown = this._left.visible;
        this._barSolid = next;
        this.sync();
        // Coming back from a solid bar: start from transparent so they fade in, not pop.
        if (!next && !wasShown) {
            this._left.opacity = 0;
            this._right.opacity = 0;
        }
        const target = next ? 0 : this._island.opacity;
        for (const ear of [this._left, this._right]) {
            if (!ear.visible)
                continue;
            ear.remove_transition('opacity');
            ear.ease({
                opacity: target,
                duration: FADE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onStopped: () => {
                    if (this._barSolid && this._left)
                        ear.visible = false;
                },
            });
        }
    }

    sync() {
        if (!this._island)
            return;
        const {x, y, width, height, opacity, visible, translation_y: ty} = this._island;
        // Where the island actually is on screen, with its scale about its pivot point.
        const {scale_x: sx, scale_y: sy} = this._island;
        const pivot = this._island.pivot_point;
        const left = x + width * pivot.x * (1 - sx);
        const top = y + ty + height * pivot.y * (1 - sy);
        const size = this._earSize(height * sy);
        const show = this._enabled && visible && opacity > 0 && size >= MIN_EAR_SIZE;
        const earY = Math.round(top);
        const leftX = Math.round(left) - size;
        const rightX = Math.round(left + width * sx) - OVERLAP;
        for (const [ear, ex] of [[this._left, leftX], [this._right, rightX]]) {
            const fading = Boolean(ear.get_transition('opacity'));
            if (!show || (this._barSolid && !fading)) {
                ear.remove_transition('opacity');
                ear.visible = false;
                continue;
            }
            if (!ear.visible) {
                ear.visible = true;
                ear.opacity = this._barSolid ? 0 : opacity;
            } else if (!fading) {
                ear.opacity = opacity;
            }
            if (ear.height !== size) {
                ear.set_size(size + OVERLAP, size);
                ear.queue_repaint();
            }
            ear.set_position(ex, earY);
        }
    }

    _earSize(height) {
        let radius = 0;
        try {
            radius = this._island.get_theme_node().get_border_radius(St.Corner.BOTTOMLEFT);
        } catch {
            // Not styled yet (off stage): fall back to the full size.
        }
        return Math.max(0, Math.min(EAR_SIZE, Math.floor(height - radius)));
    }

    destroy() {
        if (!this._island)
            return;
        this._signals.destroy();
        for (const ear of [this._left, this._right]) {
            ear.remove_all_transitions();
            Main.layoutManager.removeChrome(ear);
            ear.destroy();
        }
        this._left = null;
        this._right = null;
        this._island = null;
    }
}
