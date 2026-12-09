import St from 'gi://St';

// Cairo colours matching stylesheet.css (cairo can't read CSS, so they live here too).
export const COLORS = {
    normal: [0.30, 0.64, 1.0],
    warn: [1.0, 0.62, 0.04],
    crit: [1.0, 0.27, 0.23],
    down: [0.30, 0.64, 1.0],
    up: [0.19, 0.82, 0.35],
    dim: [1, 1, 1],
};

function roundedRect(cr, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    cr.newSubPath();
    cr.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0);
    cr.arc(x + w - rr, y + h - rr, rr, 0, Math.PI / 2);
    cr.arc(x + rr, y + h - rr, rr, Math.PI / 2, Math.PI);
    cr.arc(x + rr, y + rr, rr, Math.PI, 1.5 * Math.PI);
    cr.closePath();
}

// A DrawingArea that repaints only when its data changes, never on a timer.
function makeArea(styleClass, height, draw) {
    const area = new St.DrawingArea({style_class: styleClass, x_expand: true, height});
    area.connect('repaint', () => {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        try {
            draw(cr, w, h);
        } finally {
            cr.$dispose();
        }
    });
    return area;
}

// History line graph. `series` is [{color: [r,g,b]}]; `setData` takes one array per series,
// oldest first, drawn right-aligned so a short history grows in from the right.
export class Sparkline {
    constructor(series, height, slots = 60) {
        this._series = series;
        this._slots = slots;
        this._data = series.map(() => []);
        this._max = 100;
        this.actor = makeArea('di-dash-graph', height, (cr, w, h) => this._draw(cr, w, h));
    }

    // `max` is the value at the top edge; `colors` optionally recolours the series per update.
    setData(data, max, colors = null) {
        this._data = data.map(d => d ?? []);
        this._max = Math.max(max, 1e-6);
        if (colors)
            this._series.forEach((s, i) => (s.color = colors[i] ?? s.color));
        this.actor.queue_repaint();
    }

    _draw(cr, w, h) {
        cr.setSourceRGBA(1, 1, 1, 0.12);
        cr.setLineWidth(1);
        for (const frac of [0.5, 1]) {
            const y = Math.round(h - 0.5 - (h - 1) * frac) + 0.5;
            cr.moveTo(0, y);
            cr.lineTo(w, y);
        }
        cr.stroke();

        const step = w / (this._slots - 1);
        this._series.forEach((s, i) => {
            const values = this._data[i].slice(-this._slots);
            if (values.length < 2)
                return;
            const x0 = w - (values.length - 1) * step;
            const yOf = v => h - 1 - Math.min(1, Math.max(0, v / this._max)) * (h - 3);
            const trace = () => values.forEach((v, k) =>
                (k === 0 ? cr.moveTo(x0, yOf(v)) : cr.lineTo(x0 + k * step, yOf(v))));
            const [r, g, b] = s.color;
            trace();
            cr.lineTo(w, h);
            cr.lineTo(x0, h);
            cr.closePath();
            cr.setSourceRGBA(r, g, b, 0.16);
            cr.fill();
            trace();
            cr.setSourceRGBA(r, g, b, 1);
            cr.setLineWidth(1.5);
            cr.stroke();
        });
    }
}

// Per-core usage as upright mini bars; wraps into two rows once there are many cores.
export class CoreBars {
    constructor(height) {
        this._cores = [];
        this.actor = makeArea('di-dash-cores', height, (cr, w, h) => this._draw(cr, w, h));
    }

    setCores(cores) {
        this._cores = cores ?? [];
        this.actor.queue_repaint();
    }

    _draw(cr, w, h) {
        const n = this._cores.length;
        if (n === 0)
            return;
        const rows = n > 8 ? 2 : 1;
        const perRow = Math.ceil(n / rows);
        const gap = 3;
        const rowGap = 3;
        const barW = Math.min(30, (w - gap * (perRow - 1)) / perRow);
        const barH = (h - rowGap * (rows - 1)) / rows;
        const total = perRow * barW + (perRow - 1) * gap;
        const x0 = 0 + Math.max(0, (w - total) / 2);
        this._cores.forEach((pct, i) => {
            const x = x0 + (i % perRow) * (barW + gap);
            const y = Math.floor(i / perRow) * (barH + rowGap);
            cr.setSourceRGBA(1, 1, 1, 0.14);
            roundedRect(cr, x, y, barW, barH, 2);
            cr.fill();
            const fill = barH * Math.min(1, Math.max(0, pct / 100));
            if (fill < 0.5)
                return;
            const tone = pct >= 90 ? 'crit' : pct >= 75 ? 'warn' : 'normal';
            const [r, g, b] = COLORS[tone];
            cr.setSourceRGBA(r, g, b, 1);
            roundedRect(cr, x, y + barH - fill, barW, fill, 2);
            cr.fill();
        });
    }
}

// Small theme-independent glyphs for the compact pill: symbolic icon names for CPU/RAM differ
// between icon themes (Adwaita has none), so draw them.
export function makeGlyph(kind, size = 12) {
    const area = new St.DrawingArea({style_class: 'di-dash-glyph', width: size, height: size});
    area.connect('repaint', () => {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        try {
            cr.setSourceRGBA(1, 1, 1, 0.7);
            cr.setLineWidth(1.2);
            if (kind === 'cpu') {
                // Chip: body with pins on every side.
                roundedRect(cr, 2.5, 2.5, w - 5, h - 5, 1.5);
                cr.stroke();
                for (const p of [w * 0.38, w * 0.62]) {
                    cr.moveTo(p, 0.5);
                    cr.lineTo(p, 2.5);
                    cr.moveTo(p, h - 2.5);
                    cr.lineTo(p, h - 0.5);
                    cr.moveTo(0.5, p);
                    cr.lineTo(2.5, p);
                    cr.moveTo(w - 2.5, p);
                    cr.lineTo(w - 0.5, p);
                }
                cr.stroke();
            } else {
                // Memory stick: wide body with a notched edge.
                roundedRect(cr, 0.8, 2.5, w - 1.6, h - 6, 1.5);
                cr.stroke();
                for (const x of [w * 0.28, w * 0.5, w * 0.72]) {
                    cr.moveTo(x, h - 3.5);
                    cr.lineTo(x, h - 0.5);
                }
                cr.stroke();
            }
        } finally {
            cr.$dispose();
        }
    });
    return area;
}
