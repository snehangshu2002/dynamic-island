import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

const SHINE_MS = 1800;
const DRIFT_MS = [5200, 7400];
const DEFAULT_GLOW = [0, 120, 215];

// The glow sits behind text, so a pale album colour at full strength washed secondary text
// (white at 65%) down to 1.9:1. Each colour gets the strongest alpha up to GLOW_MAX_ALPHA that
// still leaves that text 4.5:1 where both blobs overlap (Apple HIG, Accessibility > Vision).
const GLOW_MAX_ALPHA = 0.42;
const GLOW_MIN_ALPHA = 0.05;
const TEXT_ALPHA = 0.65;
const MIN_CONTRAST = 4.5;

function luminance(rgb) {
    const [r, g, b] = rgb.map(v => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function glowAlpha(rgb) {
    for (let a = GLOW_MAX_ALPHA; a > GLOW_MIN_ALPHA; a -= 0.01) {
        const overlap = 1 - (1 - a) ** 2;
        const bg = rgb.map(c => c * overlap);
        const fg = bg.map(c => 255 * TEXT_ALPHA + c * (1 - TEXT_ALPHA));
        if ((luminance(fg) + 0.05) / (luminance(bg) + 0.05) >= MIN_CONTRAST)
            return Math.round(a * 100) / 100;
    }
    return GLOW_MIN_ALPHA;
}

// Light effects drawn inside the island, behind its content: a sweep of light when a new
// activity takes over, and two slow colour glows (e.g. the album colour) while media plays.
// Clutter's rectangle clip can't follow rounded corners, so CSS insets this layer by the
// corner radius; glows fade to transparent before they reach the curved ends.
export const IslandFx = GObject.registerClass(
class IslandFx extends St.Widget {
    _init() {
        super._init({
            style_class: 'di-island-fx',
            x_expand: true,
            y_expand: true,
            clip_to_allocation: true,
        });
        this._destroyed = false;
        this._glowColor = null;
        this._blobs = [0, 1].map(i => {
            const blob = new St.Widget({style_class: `di-island-blob di-island-blob-${i}`, opacity: 0});
            this.add_child(blob);
            return blob;
        });
        this._shineHalo = new St.Widget({style_class: 'di-island-shine-halo', opacity: 0});
        this._shineCore = new St.Widget({style_class: 'di-island-shine-core', opacity: 0});
        this.add_child(this._shineHalo);
        this.add_child(this._shineCore);
        // Black-to-clear strips over the light at both clip edges, so a glow fades into the
        // pill's black instead of ending in a hard vertical line (the island is pure black).
        this._fades = ['left', 'right'].map(side => {
            const fade = new St.Widget({style_class: `di-island-fx-fade di-island-fx-fade-${side}`});
            this.add_child(fade);
            return fade;
        });
        this.connect('notify::allocation', () => this._layout());
    }

    _layout() {
        const w = this.width, h = this.height;
        if (w <= 0 || h <= 0)
            return;
        // Diameters and centres relative to the layer's width, chosen so each glow fades out
        // before the clip edge instead of being cut off in a hard vertical line.
        [[0.56, 0.3], [0.48, 0.72]].forEach(([size, cx], i) => {
            const d = Math.round(w * size);
            const blob = this._blobs[i];
            blob.set_size(d, d);
            blob.set_position(Math.round(w * cx - d / 2), Math.round(h / 2 - d / 2));
        });
        const halo = Math.round(Math.max(h * 1.6, 60));
        this._shineHalo.set_size(halo, halo);
        this._shineHalo.set_position(-halo / 2, Math.round(h / 2 - halo / 2));
        const core = Math.round(halo * 0.55);
        this._shineCore.set_size(core, core);
        this._shineCore.set_position(-core / 2, Math.round(h / 2 - core / 2));
        const fw = Math.round(Math.min(48, w * 0.12));
        this._fades.forEach((fade, i) => {
            fade.set_size(fw, h);
            fade.set_position(i ? w - fw : 0, 0);
        });
    }

    // A wide oval of light travels left to right, brightest halfway.
    shine() {
        const w = this.width;
        if (w <= 0 || this._destroyed)
            return;
        for (const [actor, alpha] of [[this._shineHalo, 200], [this._shineCore, 230]]) {
            actor.remove_all_transitions();
            actor.set({translation_x: 0, opacity: 0, scale_x: 1.4, scale_y: 0.8});
            actor.ease({
                translation_x: w * 1.25,
                scale_x: 2.6,
                duration: SHINE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
            actor.ease({
                opacity: alpha,
                duration: SHINE_MS * 0.35,
                mode: Clutter.AnimationMode.EASE_OUT_SINE,
                onComplete: () => {
                    if (this._destroyed)
                        return;
                    actor.ease({
                        opacity: 0,
                        duration: SHINE_MS * 0.65,
                        mode: Clutter.AnimationMode.EASE_IN_SINE,
                    });
                },
            });
        }
    }

    // rgb array, `true` for the default blue, or null for no glow.
    setGlow(color) {
        if (this._destroyed)
            return;
        const rgb = color === true ? DEFAULT_GLOW : color;
        const key = rgb ? rgb.join(',') : null;
        if (key === this._glowColor)
            return;
        const was = this._glowColor !== null;
        this._glowColor = key;
        if (rgb) {
            const [r, g, b] = rgb;
            const light = rgb.map(c => Math.min(255, Math.round(c * 1.25)));
            // The lighter blob is the brighter of the two, so it sets the cap for both.
            const alpha = glowAlpha(light);
            this._blobs[0].style = `background-gradient-start: rgba(${r},${g},${b},${alpha});`;
            this._blobs[1].style =
                `background-gradient-start: rgba(${light[0]},${light[1]},${light[2]},${alpha});`;
        }
        this._blobs.forEach((blob, i) => {
            blob.ease({
                opacity: rgb ? 255 : 0,
                duration: 600,
                mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
            });
            if (rgb && !was)
                this._drift(blob, i);
            else if (!rgb)
                this._stopDrift(blob);
        });
    }

    // Clutter repeats these itself (no per-frame code of ours); they stop with the glow.
    _drift(blob, i) {
        const w = Math.max(this.width, 120), h = Math.max(this.height, 32);
        const dx = (i ? -1 : 1) * w * 0.06, dy = (i ? 1 : -1) * h * 0.25;
        blob.set({translation_x: -dx, translation_y: -dy});
        blob.ease({
            translation_x: dx,
            duration: DRIFT_MS[i],
            mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
            repeatCount: -1,
            autoReverse: true,
        });
        blob.ease({
            translation_y: dy,
            duration: DRIFT_MS[1 - i] * 0.8,
            mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
            repeatCount: -1,
            autoReverse: true,
        });
    }

    _stopDrift(blob) {
        blob.remove_transition('translation-x');
        blob.remove_transition('translation-y');
    }

    destroy() {
        this._destroyed = true;
        for (const actor of [...this._blobs, this._shineHalo, this._shineCore])
            actor.remove_all_transitions();
        super.destroy();
    }
});
