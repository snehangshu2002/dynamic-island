// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian (adapted from Isle's worldClocks.js)
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GWeather from 'gi://GWeather?version=4.0';

const SHELL_SCHEMA = 'org.gnome.shell.world-clocks';
const INTERFACE_SCHEMA = 'org.gnome.desktop.interface';
const MAX_CITIES = 3;

// "+2h", "−6h", "+5:30h": how far `timezone` is ahead of the local time; '' when the same.
function offsetText(timezone, now) {
    const minutes = Math.round((now.to_timezone(timezone).get_utc_offset() - now.get_utc_offset()) / 60e6);
    if (minutes === 0)
        return '';
    const abs = Math.abs(minutes);
    const sign = minutes > 0 ? '+' : '−';
    return abs % 60 ? `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}h` : `${sign}${abs / 60}h`;
}

// 'Tomorrow' or 'Yesterday' when the city's date is not the local one, else ''.
function dayText(timezone, now) {
    const there = now.to_timezone(timezone);
    const key = d => d.get_year() * 400 + d.get_day_of_year();
    const diff = key(there) - key(now);
    return diff > 0 ? 'Tomorrow' : diff < 0 ? 'Yesterday' : '';
}

// The cities of GNOME's World Clocks (the calendar menu's list), first few only. Read-only;
// a missing schema or an unreadable location just means no cities.
export class WorldClocks {
    constructor(onChanged) {
        this._onChanged = onChanged;
        this._settings = null;
        this._changedId = 0;
        this._cities = [];
        this._interface = null;
        const source = Gio.SettingsSchemaSource.get_default();
        if (!source?.lookup(SHELL_SCHEMA, true) || !source.lookup(INTERFACE_SCHEMA, true))
            return;
        this._interface = new Gio.Settings({schema_id: INTERFACE_SCHEMA});
        this._settings = new Gio.Settings({schema_id: SHELL_SCHEMA});
        this._changedId = this._settings.connect('changed::locations', () => {
            this._read();
            this._onChanged?.();
        });
        this._read();
    }

    _read() {
        this._cities = [];
        try {
            const world = GWeather.Location.get_world();
            for (const serialized of this._settings.get_value('locations').deepUnpack()) {
                const location = world?.deserialize(serialized);
                const timezone = location?.get_timezone();
                if (timezone)
                    this._cities.push({name: location.get_city_name() || location.get_name(), timezone});
            }
        } catch (e) {
            console.warn(`dynamic-island: could not read the world clocks: ${e.message}`);
            this._cities = [];
        }
    }

    // [{name, time, meta}] for up to three cities, west to east; meta is "Tomorrow · +5:30h".
    // `now` is a GLib.DateTime in local time.
    read(now) {
        if (!this._cities.length)
            return [];
        const twelve = this._interface.get_string('clock-format') === '12h';
        const offset = c => c.timezone.get_offset(c.timezone.find_interval(GLib.TimeType.UNIVERSAL, now.to_unix()));
        return [...this._cities].sort((a, b) => offset(a) - offset(b)).slice(0, MAX_CITIES).map(c => ({
            name: c.name,
            time: now.to_timezone(c.timezone).format(twelve ? '%l:%M %p' : '%H:%M').trim(),
            meta: [dayText(c.timezone, now), offsetText(c.timezone, now)].filter(Boolean).join(' · '),
        }));
    }

    destroy() {
        if (this._changedId)
            this._settings.disconnect(this._changedId);
        this._changedId = 0;
        this._settings = null;
        this._interface = null;
        this._cities = [];
        this._onChanged = null;
    }
}
