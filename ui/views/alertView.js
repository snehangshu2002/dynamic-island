import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {playMotion} from '../motions.js';

const TONES = ['good', 'warn'];

// Short system alert (lock keys, Do Not Disturb, power, removable drives): icon, title and
// an optional detail. Opens on its own and closes when the provider's activity times out.
// No compact form, so it never takes the split pill.
export class AlertView {
    constructor() {
        this.autoExpand = true;
        this.expandedSize = [300, 44];
        this.compactSize = [120, 32];
        this.compactActor = null;
        this._motionKey = null;

        this.actor = new St.BoxLayout({
            style_class: 'di-alert',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._icon = new St.Icon({
            style_class: 'di-alert-icon',
            icon_size: 18,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = new St.Label({
            style_class: 'di-alert-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        // Drive names can be long; the detail must stay readable, so the title gives way.
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._detail = new St.Label({
            style_class: 'di-alert-detail',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.add_child(this._icon);
        this.actor.add_child(this._title);
        this.actor.add_child(this._detail);
    }

    update(data) {
        // Removable drives come with a Gio.Icon (several fallback names); others with a name.
        if (typeof data.icon === 'string')
            this._icon.icon_name = data.icon;
        else
            this._icon.gicon = data.icon;
        this._title.text = data.title;
        this._detail.text = data.detail ?? '';
        this._detail.visible = Boolean(data.detail);
        for (const tone of TONES) {
            if (tone === data.tone)
                this.actor.add_style_class_name(`di-alert-${tone}`);
            else
                this.actor.remove_style_class_name(`di-alert-${tone}`);
        }

        // Once per alert; update() runs again on every queue change. data.motion picks the motion; bell-like
        // alerts ring, anything else pulses.
        const key = `${data.title}|${data.detail ?? ''}|${data.tone ?? ''}`;
        if (key !== this._motionKey) {
            this._motionKey = key;
            const bell = typeof data.icon === 'string' && /notif|bell|alarm/.test(data.icon);
            playMotion(this._icon, data.motion ?? (bell ? 'ring' : 'pulse'), {delay: 200});
        }
    }

    setActive(active) {
        if (!active)
            this._motionKey = null;
    }

    setExpanded(_expanded) {
    }

    destroy() {
        this.actor.destroy();
    }
}
