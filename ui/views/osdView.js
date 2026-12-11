import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {playMotion} from '../motions.js';

// Volume / brightness level: icon, bar, percentage. Opens on its own and closes when the
// provider's activity times out.
export class OsdView {
    constructor() {
        this.autoExpand = true;
        this.expandedSize = [280, 44];
        this.compactSize = [120, 32];
        this.compactActor = null;
        this._active = false;

        this.actor = new St.BoxLayout({style_class: 'di-osd', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._icon = new St.Icon({style_class: 'di-osd-icon', icon_size: 18, y_align: Clutter.ActorAlign.CENTER});
        this._bar = new St.Widget({
            style_class: 'di-osd-bar',
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._fill = new St.Widget({style_class: 'di-osd-fill', x_expand: true, y_expand: true});
        this._fill.set_pivot_point(0, 0.5);
        this._fill.scale_x = 0;
        this._bar.add_child(this._fill);
        this._value = new St.Label({style_class: 'di-osd-value', y_align: Clutter.ActorAlign.CENTER});

        this.actor.add_child(this._icon);
        this.actor.add_child(this._bar);
        this.actor.add_child(this._value);
    }

    update(data) {
        this._icon.gicon = data.icon ?? null;
        const fraction = Math.min(1, data.level / data.maxLevel);
        // Set directly, like GNOME's own OSD level bar: updates arrive in bursts while a key
        // is held, and the island's expand animation already carries the motion.
        this._fill.scale_x = fraction;
        // GNOME's volume can go past 100% when over-amplification is on.
        if (data.level > 1)
            this._fill.add_style_class_name('di-osd-fill-over');
        else
            this._fill.remove_style_class_name('di-osd-fill-over');
        this._value.text = `${Math.round(data.level * 100)}%`;
    }

    // The icon rises once as the OSD opens, not on every level tick of a held key.
    setActive(active) {
        if (active && !this._active)
            playMotion(this._icon, 'rise', {delay: 120});
        this._active = active;
    }

    setExpanded(_expanded) {
    }

    destroy() {
        this.actor.destroy();
    }
}
