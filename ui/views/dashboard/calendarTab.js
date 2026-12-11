import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {Agenda} from './agenda.js';
import {MonthGrid} from './monthGrid.js';
import {WorldStrip} from './worldStrip.js';
import {label} from './widgets.js';
import {VERTICAL} from '../../../core/compat.js';
import {dayKeyOf} from '../../../core/eventParse.js';

// Clock and date, a month grid you can pick days from, the picked day's events and the world
// clocks. Everything derives from the `now` the view is given on each update, so there is no
// timer of its own; the grid is built once and only retexted. Events come from a model set by
// the extension (setModel); without one the agenda stays empty.
export class CalendarTab {
    constructor() {
        this._monthOffset = 0;
        this._selected = null; // 'YYYY-MM-DD'; null follows today
        this._key = '';
        this._minuteKey = '';
        this._now = null;
        this._weekStart = 0;
        this._model = null;
        this._modelId = 0;
        this._destroyed = false;
        this._dirty = false; // events changed: redraw even if the month and day did not

        this.actor = new St.BoxLayout({style_class: 'di-dash-calendar', x_expand: true, y_expand: true});
        this.actor.add_child(this._buildSide());
        this._grid = new MonthGrid({
            onNav: delta => this._goTo(this._monthOffset + delta),
            onPick: (key, dt) => this._pick(key, dt),
        });
        // Names kept for the existing tests and callers.
        this._prev = this._grid.prev;
        this._next = this._grid.next;
        this._title = this._grid.title;
        this._heads = this._grid.heads;
        this._cells = this._grid.cells;
        this.actor.add_child(this._grid.actor);
        this.actor.connect('destroy', () => this._onDestroy());
    }

    _buildSide() {
        const side = new St.BoxLayout({style_class: 'di-dash-cal-side', ...VERTICAL, x_expand: true});
        const top = new St.BoxLayout({x_expand: true});
        this._clock = label('', 'di-dash-clock', {x_expand: true, x_align: Clutter.ActorAlign.START});
        this._todayButton = new St.Button({
            style_class: 'di-dash-button di-dash-today',
            label: 'Today',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._todayButton.connect('clicked', () => this._today());
        top.add_child(this._clock);
        top.add_child(this._todayButton);
        this._date = label('', 'di-dash-date', {x_align: Clutter.ActorAlign.START});
        this._date.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._agenda = new Agenda();
        this._world = new WorldStrip();
        side.add_child(top);
        side.add_child(this._date);
        side.add_child(this._buildWeather());
        side.add_child(this._agenda.actor);
        side.add_child(this._world.actor);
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

    // model: {calendar: CalendarEvents, worldClocks: WorldClocks | null}, or null.
    setModel(model) {
        if (this._destroyed)
            return;
        this._model?.calendar.disconnect(this._modelId);
        this._model = model;
        this._modelId = model ? model.calendar.connect(() => this._onModelChanged()) : 0;
        this._agenda.setModel(model?.calendar ?? null);
        this._dirty = true;
        this._key = '';
        this._minuteKey = '';
        this._renderGrid();
        this._tickMinute();
    }

    _onModelChanged() {
        if (this._destroyed)
            return;
        this._dirty = true;
        this._renderGrid();
    }

    _today() {
        this._selected = null;
        this._goTo(0);
    }

    _goTo(offset) {
        this._monthOffset = offset;
        this._renderGrid();
    }

    // A click on a day: select it, and show its month when it belongs to another.
    _pick(key, dt) {
        this._selected = key;
        const now = this._now;
        this._monthOffset = now ? (dt.get_year() - now.get_year()) * 12 + dt.get_month() - now.get_month() : 0;
        this._renderGrid();
    }

    // Opening the dashboard again should start on today.
    reset() {
        if (this._monthOffset !== 0 || this._selected !== null) {
            this._selected = null;
            this._goTo(0);
        }
    }

    update({now, time, date, weekStart}) {
        this._clock.text = time;
        this._date.text = date;
        if (!now)
            return;
        this._now = now;
        this._weekStart = weekStart;
        this._agenda.setTwelveHour(/[AP]M$/i.test(time));
        this._renderGrid();
        this._tickMinute(time);
    }

    // Finished events dim and the world clocks move on once a minute.
    _tickMinute(time = this._clock.text) {
        const now = this._now;
        const key = `${time}/${now ? dayKeyOf(now) : ''}`;
        if (!now || key === this._minuteKey)
            return;
        this._minuteKey = key;
        this._model?.calendar.touch();
        this._agenda.refresh();
        this._world.update(this._model?.worldClocks?.read(now) ?? []);
    }

    // Redraws when the month, day or events changed, and then tells the calendars which days
    // are on screen.
    _renderGrid() {
        const now = this._now;
        if (!now || this._destroyed)
            return;
        const todayKey = dayKeyOf(now);
        const selected = this._selected ?? todayKey;
        const key = `${todayKey}/${this._weekStart}/${this._monthOffset}/${selected}`;
        const moved = key !== this._key;
        if (!moved && !this._dirty)
            return;
        this._key = key;
        this._dirty = false;

        const first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 0, 0, 0).add_months(this._monthOffset);
        this._grid.title.text = first.format('%B %Y');
        this._setClass(this._todayButton, 'di-dash-today-idle', this._monthOffset === 0 && selected === todayKey);
        // Asking the calendars for a new range can answer with 'changed' straight away; that
        // lands back here as an events-changed redraw, not as a move.
        this._grid.render({first, weekStart: this._weekStart, today: todayKey, selected,
            busy: this._busy(first)});
        if (moved && this._model) {
            const span = this._grid.span;
            if (span)
                this._model.calendar.setRange(...span);
        }
        this._agenda.show(selected, this._headingFor(selected, now));
    }

    _busy(first) {
        const busy = new Set();
        const calendar = this._model?.calendar;
        if (!calendar)
            return busy;
        // The grid also shows a few days of the months on either side.
        for (const month of [first.add_months(-1), first, first.add_months(1)]) {
            const prefix = dayKeyOf(month).slice(0, 8);
            for (const day of calendar.busyDays(month.get_year(), month.get_month()))
                busy.add(`${prefix}${String(day).padStart(2, '0')}`);
        }
        return busy;
    }

    _headingFor(key, now) {
        const today = GLib.DateTime.new_local(now.get_year(), now.get_month(), now.get_day_of_month(), 0, 0, 0);
        const labels = [[today.add_days(-1), 'Yesterday'], [today, 'Today'], [today.add_days(1), 'Tomorrow']];
        const hit = labels.find(([dt]) => dayKeyOf(dt) === key);
        if (hit)
            return hit[1];
        return GLib.DateTime.new_local(+key.slice(0, 4), +key.slice(5, 7), +key.slice(8, 10), 0, 0, 0).format('%a %-d %b');
    }

    _setClass(actor, name, on) {
        if (on)
            actor.add_style_class_name(name);
        else
            actor.remove_style_class_name(name);
    }

    _onDestroy() {
        this._destroyed = true;
        this._model?.calendar.disconnect(this._modelId);
        this._model = null;
        this._agenda.destroy();
    }
}
