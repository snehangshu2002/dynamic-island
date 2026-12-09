import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

export const MASCOT_SHAPES = ['circle', 'cloud', 'teardrop', 'triangle', 'cube', 'squircle', 'spark', 'pixel'];
export const MASCOT_COLORS = Object.freeze({
    teal: '#00b894',
    blue: '#0984e3',
    purple: '#7c5dfa',
    orange: '#ff7600',
    pink: '#ff2e93',
    black: '#1c1c1e',
    brown: '#8d5b34',
    clay: '#d97757',
});

const SIZE = 22;
const TICK_MS = 45;
const EYE_REACH = 2.6;        // px the eyes may move from rest
const TILT_DEG = 6;
const FOLLOW = 0.3;           // lerp factor per tick
const REACH_PX = 260;         // pointer distance that maps to full eye reach
const BLINK_TICKS = 3;
const BLINK_MIN_MS = 4000;
const BLINK_SPAN_MS = 2000;
// Spark: rays turn once every ~12 s and breathe in and out.
const SPARK_RAYS = 10;
const SPARK_SPIN_DEG = 360 * TICK_MS / 12000;
const SPARK_PULSE = 0.08;           // radians of pulse phase per tick
// Pixel critter: an 11x11 grid of 2 px cells; legs swap every WALK_TICKS (~0.3 s).
const PX = 2;
const WALK_TICKS = 7;

function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// A small geometric companion with white pill eyes that follow the pointer. Pure UI: it is
// told its shape, colour and moods, and calls onClick(). The pointer is only polled while
// the bot is mapped *and* its owner says it is on screen (setRunning), so a hidden, faded,
// fullscreen-covered or destroyed bot costs nothing.
export class MascotBot {
    constructor({onClick = null} = {}) {
        this._shape = 'cloud';
        this._rgb = hexToRgb(MASCOT_COLORS.teal);
        this._eye = [0, 0];
        this._eyeGoal = [0, 0];
        this._tilt = 0;
        this._blink = 0;
        this._spin = 0;
        this._pulse = 0;
        this._walk = 0;
        this._nextBlinkUs = 0;
        this._tickId = 0;
        this._running = false;
        this._pendingBounce = false;
        this._bobbing = false;
        this._destroyed = false;

        this._area = new St.DrawingArea({
            style_class: 'di-mascot-face',
            width: SIZE,
            height: SIZE,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._area.set_pivot_point(0.5, 0.5);
        this._area.connect('repaint', () => this._draw());

        this.actor = new St.Button({
            style_class: 'di-mascot',
            can_focus: false,
            child: this._area,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.set_pivot_point(0.5, 0.5);
        this.actor.connect('clicked', () => onClick?.());
        this._mappedId = this.actor.connect('notify::mapped', () => this._syncTimer());
    }

    get ticking() {
        return this._tickId !== 0;
    }

    setShape(shape) {
        this._shape = MASCOT_SHAPES.includes(shape) ? shape : 'cloud';
        this._area.queue_repaint();
    }

    setColor(name) {
        this._rgb = hexToRgb(MASCOT_COLORS[name] ?? MASCOT_COLORS.teal);
        this._area.queue_repaint();
    }

    // The owner's view of whether the bot can be seen (island shown, dashboard pill on it).
    setRunning(running) {
        this._running = Boolean(running);
        this._syncTimer();
    }

    // A happy hop. If the bot is off screen right now, it hops when it comes back.
    bounce() {
        if (this._destroyed)
            return;
        if (!this.ticking) {
            this._pendingBounce = true;
            return;
        }
        this._pendingBounce = false;
        this.actor.remove_transition('translation-y');
        this.actor.ease({
            translation_y: -5,
            duration: 160,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                if (!this._destroyed)
                    this.actor.ease({translation_y: 0, duration: 320, mode: Clutter.AnimationMode.EASE_OUT_BOUNCE});
            },
        });
    }

    // A gentle beat while media plays.
    setBobbing(on) {
        on = Boolean(on);
        if (on === this._bobbing)
            return;
        this._bobbing = on;
        this._syncBob();
    }

    _syncBob() {
        this._area.remove_transition('translation-y');
        if (this._bobbing && this.ticking) {
            this._area.translation_y = 0;
            this._area.ease({
                translation_y: -1.5,
                duration: 300,
                mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                repeatCount: -1,
                autoReverse: true,
            });
        } else {
            this._area.translation_y = 0;
        }
    }

    _syncTimer() {
        const want = !this._destroyed && this._running && this.actor.mapped;
        if (want === this.ticking)
            return;
        if (want) {
            this._scheduleBlink();
            this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK_MS, () => this._tick());
            this._syncBob();
            if (this._pendingBounce)
                this.bounce();
        } else {
            GLib.source_remove(this._tickId);
            this._tickId = 0;
            this._syncBob();
        }
    }

    _scheduleBlink() {
        this._nextBlinkUs = GLib.get_monotonic_time() + (BLINK_MIN_MS + Math.random() * BLINK_SPAN_MS) * 1000;
    }

    // Moves the eyes a step toward the pointer; repaints only when something visibly changed.
    _tick() {
        const [px, py] = global.get_pointer();
        const [ax, ay] = this._area.get_transformed_position();
        const dx = px - (ax + SIZE / 2);
        const dy = py - (ay + SIZE / 2);
        this._eyeGoal = [clamp(dx / REACH_PX, -1, 1) * EYE_REACH, clamp(dy / REACH_PX, -1, 1) * EYE_REACH];

        let dirty = false;
        for (const i of [0, 1]) {
            const next = this._eye[i] + (this._eyeGoal[i] - this._eye[i]) * FOLLOW;
            if (Math.abs(next - this._eye[i]) > 0.04) {
                this._eye[i] = next;
                dirty = true;
            }
        }
        // Pixel art goes blurry when rotated, so the critter stays upright.
        const tiltGoal = this._shape === 'pixel' ? 0 : clamp(dx / REACH_PX, -1, 1) * TILT_DEG;
        const tilt = this._tilt + (tiltGoal - this._tilt) * FOLLOW;
        if (Math.abs(tilt - this._tilt) > 0.1) {
            this._tilt = tilt;
            this._area.rotation_angle_z = tilt;
        }

        if (this._blink > 0) {
            this._blink--;
            dirty = true;
            if (this._blink === 0)
                this._scheduleBlink();
        } else if (GLib.get_monotonic_time() >= this._nextBlinkUs) {
            this._blink = BLINK_TICKS;
            dirty = true;
        }
        // The spark's rays move on their own, so it redraws every tick (only while ticking,
        // i.e. while it is on screen).
        if (this._shape === 'spark') {
            this._spin = (this._spin + SPARK_SPIN_DEG) % 360;
            this._pulse = (this._pulse + SPARK_PULSE) % (2 * Math.PI);
            dirty = true;
        }
        if (this._shape === 'pixel') {
            this._walk = (this._walk + 1) % (WALK_TICKS * 2);
            if (this._walk % WALK_TICKS === 0)
                dirty = true;
        }
        if (dirty)
            this._area.queue_repaint();
        return GLib.SOURCE_CONTINUE;
    }

    _bodyPath(cr, s) {
        const m = 2;
        const w = s - m * 2;
        switch (this._shape) {
        case 'circle':
            cr.arc(s / 2, s / 2, w / 2, 0, 2 * Math.PI);
            return s / 2;
        case 'squircle':
            this._roundRect(cr, m, m, w, w, w * 0.36);
            return s / 2;
        case 'teardrop':
            cr.moveTo(s / 2, m);
            cr.curveTo(s / 2 + w * 0.2, m + w * 0.25, s - m, s * 0.45, s - m, s * 0.6);
            cr.arc(s / 2, s * 0.6, w / 2, 0, Math.PI);
            cr.curveTo(m, s * 0.45, s / 2 - w * 0.2, m + w * 0.25, s / 2, m);
            cr.closePath();
            return s * 0.62;
        case 'triangle': {
            const r = 3;
            const pts = [[s / 2, m + 1], [s - m, s - m - 1], [m, s - m - 1]];
            for (let i = 0; i < 3; i++) {
                const [x0, y0] = pts[i];
                const [x1, y1] = pts[(i + 1) % 3];
                const [x2, y2] = pts[(i + 2) % 3];
                // Each corner is rounded by stopping short and curving through the vertex.
                const a = [x1 + (x0 - x1) * r / Math.hypot(x0 - x1, y0 - y1), y1 + (y0 - y1) * r / Math.hypot(x0 - x1, y0 - y1)];
                const b = [x1 + (x2 - x1) * r / Math.hypot(x2 - x1, y2 - y1), y1 + (y2 - y1) * r / Math.hypot(x2 - x1, y2 - y1)];
                if (i === 0)
                    cr.moveTo(...a);
                else
                    cr.lineTo(...a);
                cr.curveTo(x1, y1, x1, y1, ...b);
            }
            cr.closePath();
            return s * 0.66;
        }
        case 'cube':
            this._roundRect(cr, m, m + 4, w, w - 4, 3);
            return s * 0.6;
        case 'pixel': {
            // Blocky critter on a 2 px grid: body, stubby arms, four legs that take turns
            // lifting (a walk on the spot). Whole cells only, so it stays crisp.
            const rect = (x, y, w, h) => cr.rectangle(x * PX, y * PX, w * PX, h * PX);
            const step = this._walk < WALK_TICKS ? 0 : 1;
            rect(2, 2, 7, 5);           // body
            rect(1, 4, 1, 2);           // arms
            rect(9, 4, 1, 2);
            [2, 4, 6, 8].forEach((x, k) => rect(x, 7, 1, k % 2 === step ? 1 : 2));
            return 4.5 * PX;
        }
        case 'spark':
            // Only the centre disc is a path; the rays are stroked in _drawSparkRays.
            cr.arc(s / 2, s / 2, s * 0.27, 0, 2 * Math.PI);
            return s / 2;
        case 'cloud':
        default:
            cr.arc(s * 0.3, s * 0.58, s * 0.24, 0, 2 * Math.PI);
            cr.newSubPath();
            cr.arc(s * 0.7, s * 0.58, s * 0.24, 0, 2 * Math.PI);
            cr.newSubPath();
            cr.arc(s * 0.5, s * 0.42, s * 0.3, 0, 2 * Math.PI);
            cr.newSubPath();
            this._roundRect(cr, s * 0.14, s * 0.5, s * 0.72, s * 0.32, s * 0.16);
            return s * 0.58;
        }
    }

    // Rounded rays of alternating length around the disc, turning and breathing.
    _drawSparkRays(cr, s) {
        const c = s / 2;
        const breathe = Math.sin(this._pulse) * 0.03 * s;
        cr.setLineWidth(s * 0.12);
        cr.setLineCap(1); // ROUND
        for (let k = 0; k < SPARK_RAYS; k++) {
            const a = (this._spin + k * 360 / SPARK_RAYS) * Math.PI / 180;
            const outer = (k % 2 ? s * 0.34 : s * 0.4) + (k % 2 ? -breathe : breathe);
            const inner = s * 0.2;
            cr.moveTo(c + Math.cos(a) * inner, c + Math.sin(a) * inner);
            cr.lineTo(c + Math.cos(a) * outer, c + Math.sin(a) * outer);
        }
        cr.stroke();
    }

    // Tall dark eyes that shift a whole pixel toward the pointer; a blink squashes them.
    _drawPixelEyes(cr) {
        const [ox, oy] = this._eye.map(v => Math.round(clamp(v / EYE_REACH, -1, 1)));
        const h = this._blink > 0 ? 1 : 4;
        const y = (this._blink > 0 ? 5 : 3) * PX + oy * PX;
        cr.setSourceRGBA(0.05, 0.05, 0.06, 0.92);
        for (const x of [3.5, 6.5])
            cr.rectangle(Math.round(x * PX + ox * PX), y, PX, h);
        cr.fill();
    }

    _roundRect(cr, x, y, w, h, r) {
        cr.newSubPath();
        cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
        cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
        cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
        cr.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
        cr.closePath();
    }

    _draw() {
        const cr = this._area.get_context();
        try {
            const s = SIZE;
            const [r, g, b] = this._rgb;
            const eyeY = this._bodyPath(cr, s);
            cr.setSourceRGB(r, g, b);
            cr.fill();
            if (this._shape === 'spark')
                this._drawSparkRays(cr, s);

            if (this._shape === 'cube') {
                // Lighter lid gives the block a hint of depth.
                cr.moveTo(4, 6);
                cr.lineTo(8, 2);
                cr.lineTo(s - 2, 2);
                cr.lineTo(s - 6, 6);
                cr.closePath();
                cr.setSourceRGB(Math.min(1, r + 0.25), Math.min(1, g + 0.25), Math.min(1, b + 0.25));
                cr.fill();
            }

            // A black bot on a black island needs an edge to be seen at all.
            if (r + g + b < 0.5) {
                this._bodyPath(cr, s);
                cr.setSourceRGBA(1, 1, 1, 0.35);
                cr.setLineWidth(1);
                cr.stroke();
            }

            if (this._shape === 'pixel') {
                this._drawPixelEyes(cr);
                return;
            }
            const small = this._shape === 'spark';
            const eyeW = s * (small ? 0.11 : 0.14);
            const fullH = s * (small ? 0.22 : 0.3);
            const eyeH = this._blink > 0 ? 1.5 : fullH;
            const [ox, oy] = this._eye;
            cr.setSourceRGB(1, 1, 1);
            const gap = s * (small ? 0.1 : 0.14);
            for (const cx of [s / 2 - gap, s / 2 + gap]) {
                const x = cx - eyeW / 2 + ox;
                const y = eyeY - eyeH / 2 + oy;
                this._roundRect(cr, x, y, eyeW, eyeH, Math.min(eyeW, eyeH) / 2);
                cr.fill();
            }
        } finally {
            cr.$dispose();
        }
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        if (this._tickId)
            GLib.source_remove(this._tickId);
        this._tickId = 0;
        this.actor.disconnect(this._mappedId);
        this._area.remove_all_transitions();
        this.actor.remove_all_transitions();
        this.actor.destroy();
    }
}
