import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

const REST_SCALE = 0.2;
const BAR_CONFIGS = [
    {min: 0.25, max: 0.85, duration: 310, invert: false},
    {min: 0.35, max: 1.00, duration: 260, invert: true},
    {min: 0.20, max: 0.72, duration: 380, invert: false},
    {min: 0.40, max: 0.95, duration: 290, invert: true},
    {min: 0.25, max: 0.82, duration: 420, invert: false},
    {min: 0.30, max: 0.68, duration: 340, invert: true},
];

// Live 6-bar equalizer driven purely by Clutter looping transitions (no JS frame timers).
export const AudioVisualizer = GObject.registerClass(
class AudioVisualizer extends St.BoxLayout {
    _init(params = {}) {
        super._init({
            style_class: 'di-visualizer',
            y_align: Clutter.ActorAlign.CENTER,
            ...params,
        });
        this._playing = false;
        this._active = false;
        this._animating = false;
        this._destroyed = false;
        this._colorKey = null;

        this._bars = BAR_CONFIGS.map(() => {
            const bar = new St.Widget({
                style_class: 'di-visualizer-bar',
                width: 2,
                height: 14,
                y_align: Clutter.ActorAlign.CENTER,
            });
            bar.set_pivot_point(0.5, 0.5);
            bar.scale_y = REST_SCALE;
            this.add_child(bar);
            return bar;
        });
    }

    setPlaying(playing) {
        const next = Boolean(playing);
        if (next === this._playing)
            return;
        this._playing = next;
        this._syncAnimation();
    }

    setActive(active) {
        const next = Boolean(active);
        if (next === this._active)
            return;
        this._active = next;
        this._syncAnimation();
    }

    setColor(rgb) {
        if (this._destroyed)
            return;
        const valid = Array.isArray(rgb) && rgb.length >= 3;
        const key = valid ? `${rgb[0]},${rgb[1]},${rgb[2]}` : null;
        if (key === this._colorKey)
            return;
        this._colorKey = key;
        const style = valid ? `background-color: rgb(${rgb[0]},${rgb[1]},${rgb[2]});` : null;
        for (const bar of this._bars)
            bar.style = style;
    }

    _syncAnimation() {
        if (this._destroyed)
            return;
        const want = this._playing && this._active;
        if (want === this._animating)
            return;
        this._animating = want;

        if (want) {
            this._bars.forEach((bar, i) => {
                const cfg = BAR_CONFIGS[i];
                const from = cfg.invert ? cfg.max : cfg.min;
                const to = cfg.invert ? cfg.min : cfg.max;
                bar.remove_all_transitions();
                bar.scale_y = from;
                bar.ease({
                    scale_y: to,
                    duration: cfg.duration,
                    mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                    repeatCount: -1,
                    autoReverse: true,
                });
            });
            return;
        }

        for (const bar of this._bars) {
            bar.remove_all_transitions();
            if (this.visible) {
                bar.ease({
                    scale_y: REST_SCALE,
                    duration: 180,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
            } else {
                bar.scale_y = REST_SCALE;
            }
        }
    }

    destroy() {
        this._destroyed = true;
        this._playing = false;
        this._active = false;
        this._animating = false;
        for (const bar of this._bars)
            bar.remove_all_transitions();
        super.destroy();
    }
});
