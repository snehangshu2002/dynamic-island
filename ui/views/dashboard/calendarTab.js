import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {label} from './widgets.js';
import {VERTICAL} from '../../../core/compat.js';

const WEEKS = 6;

// Month grid plus a big clock. Everything derives from the `now` the view is given on each
// update, so there is no timer of its own; the grid is built once and only retexted.
export class CalendarTab {
    constructor() {
        this._monthOffset = 0;
        this._key = '';
        this._now = null;
        this._weekStart = 0;

        this.actor = new St.BoxLayout({style_class: 'di-dash-calendar', x_expand: true, y_expand: true});
        this.actor.add_child(this._buildSide());
        this.actor.add_child(this._buildMonth());
    }

    _buildSide() {
        const side = new St.BoxLayout({
            style_class: 'di-dash-cal-side',
            ...VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._clock = label('', 'di-dash-clock');
        this._date = label('', 'di-dash-date');
        this._date.clutter_text.line_wrap = true;
        this._todayButton = new St.Button({
            style_class: 'di-dash-button di-dash-today',
            label: 'Today',
            x_align: Clutter.ActorAlign.START,
        });
        this._todayButton.connect('clicked', () => this._goTo(0));
        side.add_child(this._clock);
        side.add_child(this._date);
        side.add_child(this._buildWeather());
        side.add_child(this._todayButton);
        return side;
    }

    _buildWeather() {
        this._weather = new St.BoxLayout({style_class: 'di-dash-weather', x_align: Clutter.ActorAlign.START, visible: false});
        this._weatherIcon = new St.Icon({style_class: 'di-dash-weather-icon', icon_size: 16, y_align: Clutter.ActorAlign.CENTER});
        this._weatherTemp = label('', 'di-dash-weather-temp');
        this._weatherInfo = label('', 'di-dash-weather-info');
        this._weather.add_child(this._weatherIcon);
        this._weather.add_child(this._weatherTemp);
        this._weather.add_child(this._weatherInfo);
        return this._weather;
    }

    // data: {place, temp, high, low, unit, label, icon} or null to hide the pill.
    setWeather(data) {
        this._weather.visible = Boolean(data);
        if (!data)
            return;
        this._weatherIcon.icon_name = data.icon;
        this._weatherTemp.text = `${data.temp}°`;
        this._weatherInfo.text = `${data.label} · H ${data.high}° L ${data.low}°`;
        this._weather.accessible_name = `${data.place}: ${data.temp}${data.unit}, ${data.label}`;
    }

    _buildMonth() {
        const month = new St.BoxLayout({style_class: 'di-dash-month', ...VERTICAL});

        const nav = new St.BoxLayout({style_class: 'di-dash-month-nav'});
        this._prev = this._navButton('go-previous-symbolic', () => this._goTo(this._monthOffset - 1));
        this._next = this._navButton('go-next-symbolic', () => this._goTo(this._monthOffset + 1));
        this._title = label('', 'di-dash-month-title', {x_expand: true, x_align: Clutter.ActorAlign.CENTER});
        nav.add_child(this._prev);
        nav.add_child(this._title);
        nav.add_child(this._next);
        month.add_child(nav);

        this._heads = [];
        this._cells = [];
        for (let r = 0; r <= WEEKS; r++) {
            const row = new St.BoxLayout({style_class: 'di-dash-week'});
            for (let c = 0; c < 7; c++) {
                const cell = label('', r === 0 ? 'di-dash-weekday' : 'di-dash-day');
                (r === 0 ? this._heads : this._cells).push(cell);
                row.add_child(cell);
            }
            month.add_child(row);
        }
        return month;
    }

    _navButton(icon, onClick) {
        const button = new St.Button({
            style_class: 'di-dash-nav',
            child: new St.Icon({icon_name: icon, icon_size: 14}),
        });
        button.connect('clicked', onClick);
        return button;
    }

    _goTo(offset) {
        this._monthOffset = offset;
        this._refreshGrid();
    }

    // Opening the dashboard again should start on the current month.
    reset() {
        if (this._monthOffset !== 0)
            this._goTo(0);
    }

    update({now, time, date, weekStart}) {
        this._clock.text = time;
        this._date.text = date;
        if (!now)
            return;
        this._now = now;
        this._weekStart = weekStart;
        this._refreshGrid();
    }

    _refreshGrid() {
        const now = this._now;
        if (!now)
            return;
        const key = `${now.get_year()}-${now.get_month()}-${now.get_day_of_month()}/${this._weekStart}/${this._monthOffset}`;
        if (key === this._key)
            return;
        this._key = key;

        const first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 0, 0, 0)
            .add_months(this._monthOffset);
        this._title.text = first.format('%B %Y');
        this._setClass(this._todayButton, 'di-dash-today-idle', this._monthOffset === 0);

        // 2023-01-01 was a Sunday: a fixed reference for localized weekday names.
        const sunday = GLib.DateTime.new_local(2023, 1, 1, 0, 0, 0);
        this._heads.forEach((cell, i) => {
            cell.text = sunday.add_days((this._weekStart + i) % 7).format('%a').substring(0, 1).toUpperCase();
        });

        // GLib: 1 = Monday .. 7 = Sunday; the grid wants 0 = Sunday.
        const lead = ((first.get_day_of_week() % 7) - this._weekStart + 7) % 7;
        const today = [now.get_year(), now.get_month(), now.get_day_of_month()].join('-');
        this._cells.forEach((cell, i) => {
            const day = first.add_days(i - lead);
            cell.text = String(day.get_day_of_month());
            const isToday = [day.get_year(), day.get_month(), day.get_day_of_month()].join('-') === today;
            this._setClass(cell, 'di-dash-day-other', day.get_month() !== first.get_month());
            this._setClass(cell, 'di-dash-day-today', isToday);
        });
    }

    _setClass(actor, name, on) {
        if (on)
            actor.add_style_class_name(name);
        else
            actor.remove_style_class_name(name);
    }
}
