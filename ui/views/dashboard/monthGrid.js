import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {label} from './widgets.js';
import {dayKeyOf} from '../../../core/eventParse.js';
import {VERTICAL} from '../../../core/compat.js';

const WEEKS = 6;

export function setClass(actor, name, on) {
    if (on)
        actor.add_style_class_name(name);
    else
        actor.remove_style_class_name(name);
}

// Month navigation plus a 7x6 grid of day buttons. Pure view: the owner decides which month,
// which day is selected and which days are busy, and hears about clicks through callbacks.
// Built once; render() only retexts and re-classes the cells.
export class MonthGrid {
    // handlers: {onNav(delta), onPick(dayKey, date)}
    constructor({onNav, onPick}) {
        this._onPick = onPick;
        this._days = [];
        this.actor = new St.BoxLayout({style_class: 'di-dash-month', ...VERTICAL});

        const nav = new St.BoxLayout({style_class: 'di-dash-month-nav'});
        this.prev = this._navButton('go-previous-symbolic', () => onNav(-1));
        this.next = this._navButton('go-next-symbolic', () => onNav(1));
        this.title = label('', 'di-dash-month-title', {x_expand: true, x_align: Clutter.ActorAlign.CENTER});
        nav.add_child(this.prev);
        nav.add_child(this.title);
        nav.add_child(this.next);
        this.actor.add_child(nav);

        this.heads = [];
        this.cells = [];
        for (let r = 0; r <= WEEKS; r++) {
            const row = new St.BoxLayout({style_class: 'di-dash-week'});
            for (let c = 0; c < 7; c++) {
                if (r === 0) {
                    const head = label('', 'di-dash-weekday');
                    this.heads.push(head);
                    row.add_child(head);
                } else {
                    const cell = this._buildCell(this.cells.length);
                    this.cells.push(cell);
                    row.add_child(cell);
                }
            }
            this.actor.add_child(row);
        }
    }

    _navButton(icon, onClick) {
        const button = new St.Button({
            style_class: 'di-dash-nav',
            child: new St.Icon({icon_name: icon, icon_size: 14}),
        });
        button.connect('clicked', onClick);
        return button;
    }

    // A button holding the day number with a small dot under it for days that have events.
    _buildCell(index) {
        const cell = new St.Button({style_class: 'di-dash-day', can_focus: true});
        const box = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true, y_expand: true});
        cell._number = new St.Label({
            style_class: 'di-dash-day-number',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        cell._dot = new St.Widget({
            style_class: 'di-dash-dot',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.END,
            opacity: 0,
        });
        box.add_child(cell._number);
        box.add_child(cell._dot);
        cell.child = box;
        cell.connect('clicked', () => this._days[index] && this._onPick(this._days[index].key, this._days[index].dt));
        return cell;
    }

    // first: GLib.DateTime of the 1st of the month shown; today / selected: 'YYYY-MM-DD';
    // busy: Set of 'YYYY-MM-DD' keys that have events.
    render({first, weekStart, today, selected, busy}) {
        this.title.text = first.format('%B %Y');
        // 2023-01-01 was a Sunday: a fixed reference for localized weekday names.
        const sunday = GLib.DateTime.new_local(2023, 1, 1, 0, 0, 0);
        this.heads.forEach((cell, i) => {
            cell.text = sunday.add_days((weekStart + i) % 7).format('%a').substring(0, 1).toUpperCase();
        });
        // GLib: 1 = Monday .. 7 = Sunday; the grid wants 0 = Sunday.
        const lead = ((first.get_day_of_week() % 7) - weekStart + 7) % 7;
        this.cells.forEach((cell, i) => {
            const dt = first.add_days(i - lead);
            const key = dayKeyOf(dt);
            this._days[i] = {key, dt};
            cell._number.text = String(dt.get_day_of_month());
            cell._dot.opacity = busy.has(key) ? 255 : 0;
            setClass(cell, 'di-dash-day-other', dt.get_month() !== first.get_month());
            setClass(cell, 'di-dash-day-today', key === today);
            setClass(cell, 'di-dash-day-selected', key === selected);
            cell.accessible_name = dt.format('%A %-d %B %Y');
        });
        return this._days;
    }

    // [begin, end) as JS Dates covering every cell, for asking calendars for events.
    get span() {
        const first = this._days[0]?.dt;
        const last = this._days[this._days.length - 1]?.dt;
        if (!first || !last)
            return null;
        return [new Date(first.get_year(), first.get_month() - 1, first.get_day_of_month()),
            new Date(last.get_year(), last.get_month() - 1, last.get_day_of_month() + 1)];
    }
}
