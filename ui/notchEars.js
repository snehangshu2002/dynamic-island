import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const EAR_SIZE = 14;
const FADE_MS = 250;

/**
 * Draws two 14x14 concave black corners flanking the island in macOS notch mode,
 * blending the island seamlessly into the top edge of the monitor.
 */
export class NotchEars {
    constructor(island) {
        this._island = island;
        this._enabled = false;
        this._barSolid = false;
        this._signals = [];

        this._left = this._createEar(true);
        this._right = this._createEar(false);

        for (const prop of ['x', 'y', 'width', 'opacity', 'visible', 'translation-y'])
            this._track(island, `notify::${prop}`, () => this.sync());
    }

    _createEar(isLeft) {
        const area = new St.DrawingArea({
            style_class: 'di-notch-ear',
            width: EAR_SIZE,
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
            const s = EAR_SIZE;
            cr.moveTo(0, 0);
            cr.lineTo(s, 0);
            if (isLeft) {
                cr.lineTo(s, s);
                cr.arcNegative(0, s, s, 0, -Math.PI / 2);
            } else {
                cr.arcNegative(s, s, s, -Math.PI / 2, Math.PI);
            }
            cr.closePath();
            cr.setSourceRGB(0, 0, 0);
            cr.fill();
        } finally {
            cr.$dispose();
        }
    }

    _track(obj, signal, callback) {
        this._signals.push([obj, obj.connect(signal, callback)]);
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
        const {x, y, width, opacity, visible, translation_y: ty} = this._island;
        const show = this._enabled && visible && opacity > 0;
        const earY = y + ty;
        for (const [ear, ex] of [[this._left, x - EAR_SIZE], [this._right, x + width]]) {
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
            ear.set_position(ex, earY);
        }
    }

    destroy() {
        if (!this._island)
            return;
        for (const [obj, id] of this._signals)
            obj.disconnect(id);
        this._signals = [];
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
