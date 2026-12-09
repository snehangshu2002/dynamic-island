import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {toneFor} from './format.js';

// Horizontal usage bar: accent normally, orange past 75 %, red past 90 %.
export class Bar {
    constructor(styleClass = 'di-dash-bar') {
        this._tone = 'normal';
        this.actor = new St.Widget({
            style_class: styleClass,
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._fill = new St.Widget({style_class: 'di-dash-bar-fill', x_expand: true, y_expand: true});
        // Scaling a full-width fill avoids recomputing pixel widths on every update.
        this._fill.set_pivot_point(0, 0.5);
        this._fill.scale_x = 0;
        this.actor.add_child(this._fill);
    }

    setPercent(percent) {
        const value = percent ?? 0;
        this._fill.scale_x = Math.min(1, Math.max(0, value / 100));
        const tone = toneFor(value);
        if (tone === this._tone)
            return;
        this._fill.remove_style_class_name(`di-dash-bar-${this._tone}`);
        this._tone = tone;
        this._fill.add_style_class_name(`di-dash-bar-${tone}`);
    }
}

export function label(text, styleClass, props = {}) {
    return new St.Label({text, style_class: styleClass, y_align: Clutter.ActorAlign.CENTER, ...props});
}
