import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const EAR_SIZE = 14;

/**
 * Draws two 14x14 concave black corners flanking the island in macOS notch mode,
 * blending the island seamlessly into the top edge of the monitor.
 */
export class NotchEars {
    constructor(island) {
        this._island = island;
        this._enabled = false;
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

    sync() {
        if (!this._island)
            return;
        const {x, y, width, opacity, visible, translation_y: ty} = this._island;
        const show = this._enabled && visible && opacity > 0;
        this._left.visible = show;
        this._right.visible = show;
        if (!show)
            return;
        const earY = y + ty;
        this._left.set_position(x - EAR_SIZE, earY);
        this._right.set_position(x + width, earY);
        this._left.opacity = opacity;
        this._right.opacity = opacity;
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
