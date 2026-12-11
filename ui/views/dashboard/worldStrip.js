import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {label} from './widgets.js';
import {VERTICAL} from '../../../core/compat.js';

// Up to three cities from GNOME's World Clocks: name, time, and "Tomorrow · +5:30h".
// Labels are reused between updates; the strip hides itself when there are no cities.
export class WorldStrip {
    constructor() {
        this._cells = [];
        this.actor = new St.BoxLayout({style_class: 'di-dash-world', x_expand: true, visible: false});
    }

    // cities: [{name, time, meta}]
    update(cities) {
        this.actor.visible = cities.length > 0;
        while (this._cells.length < cities.length)
            this._addCell();
        this._cells.forEach((cell, i) => {
            const city = cities[i];
            cell.box.visible = Boolean(city);
            if (!city)
                return;
            cell.name.text = city.name;
            cell.time.text = city.time;
            cell.meta.text = city.meta;
            cell.meta.visible = city.meta !== '';
        });
    }

    _addCell() {
        const box = new St.BoxLayout({style_class: 'di-dash-world-city', ...VERTICAL, x_expand: true});
        const cell = {
            box,
            name: label('', 'di-dash-world-name', {x_align: Clutter.ActorAlign.START}),
            time: label('', 'di-dash-world-time', {x_align: Clutter.ActorAlign.START}),
            meta: label('', 'di-dash-world-meta', {x_align: Clutter.ActorAlign.START}),
        };
        // Long city names give way instead of widening the dashboard.
        for (const l of [cell.name, cell.meta])
            l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        box.add_child(cell.name);
        box.add_child(cell.time);
        box.add_child(cell.meta);
        this.actor.add_child(box);
        this._cells.push(cell);
    }
}
