import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

const REFRESH_SEC = 30 * 60;
const RETRY_SEC = 5 * 60;
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

// WMO weather codes (Open-Meteo docs) -> [label, symbolic icon].
function describe(code) {
    if (code === 0) return ['Clear', 'weather-clear-symbolic'];
    if (code <= 2) return ['Partly cloudy', 'weather-few-clouds-symbolic'];
    if (code === 3) return ['Overcast', 'weather-overcast-symbolic'];
    if (code <= 48) return ['Fog', 'weather-fog-symbolic'];
    if (code <= 57) return ['Drizzle', 'weather-showers-scattered-symbolic'];
    if (code <= 67) return ['Rain', 'weather-showers-symbolic'];
    if (code <= 77) return ['Snow', 'weather-snow-symbolic'];
    if (code <= 82) return ['Showers', 'weather-showers-symbolic'];
    if (code <= 86) return ['Snow showers', 'weather-snow-symbolic'];
    return ['Thunderstorm', 'weather-storm-symbolic'];
}

// Current weather for one place from Open-Meteo (no API key). Opt-in: nothing touches the
// network unless `enable-weather` is on and a location is set. No UI here.
// onUpdate(data|null): {place, temp, high, low, unit, label, icon}
export class WeatherProvider {
    constructor(settings, onUpdate) {
        this._settings = settings;
        this._onUpdate = onUpdate;
        this._session = null;
        this._cancellable = null;
        this._timerId = 0;
        this._geo = null; // {key, lat, lon, place}
        this._ids = ['enable-weather', 'weather-location', 'weather-units'].map(k =>
            settings.connect(`changed::${k}`, () => this._restart()));
        this._restart();
    }

    _restart() {
        this._stop();
        const location = this._settings.get_string('weather-location').trim();
        if (!this._settings.get_boolean('enable-weather') || !location) {
            this._onUpdate?.(null);
            return;
        }
        this._session = new Soup.Session({timeout: 20, user_agent: 'dynamic-island-gnome-extension'});
        this._cancellable = new Gio.Cancellable();
        this._refresh();
    }

    _schedule(sec) {
        if (this._timerId)
            GLib.source_remove(this._timerId);
        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, sec, () => {
            this._timerId = 0;
            this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _refresh() {
        const session = this._session;
        try {
            const location = this._settings.get_string('weather-location').trim();
            if (this._geo?.key !== location) {
                const geo = await this._getJson(`${GEO_URL}?${this._query({name: location, count: 1, format: 'json'})}`);
                const hit = geo?.results?.[0];
                if (!hit)
                    throw new Error('location not found');
                if (session !== this._session)
                    return;
                this._geo = {key: location, lat: hit.latitude, lon: hit.longitude, place: hit.name};
            }
            const fahrenheit = this._settings.get_string('weather-units') === 'fahrenheit';
            const fc = await this._getJson(`${FORECAST_URL}?${this._query({
                latitude: this._geo.lat,
                longitude: this._geo.lon,
                current: 'temperature_2m,weather_code',
                daily: 'temperature_2m_max,temperature_2m_min',
                timezone: 'auto',
                forecast_days: 1,
                temperature_unit: fahrenheit ? 'fahrenheit' : 'celsius',
            })}`);
            if (session !== this._session)
                return;
            const [label, icon] = describe(fc.current?.weather_code ?? 0);
            this._onUpdate?.({
                place: this._geo.place,
                temp: Math.round(fc.current?.temperature_2m),
                high: Math.round(fc.daily?.temperature_2m_max?.[0]),
                low: Math.round(fc.daily?.temperature_2m_min?.[0]),
                unit: fahrenheit ? '°F' : '°C',
                label,
                icon,
            });
            this._schedule(REFRESH_SEC);
        } catch (e) {
            if (session !== this._session || e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                return;
            console.debug(`dynamic-island: weather update failed: ${e.message}`);
            this._schedule(RETRY_SEC);
        }
    }

    _query(params) {
        return Object.entries(params)
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
    }

    _getJson(url) {
        const session = this._session;
        const msg = Soup.Message.new('GET', url);
        return new Promise((resolve, reject) => {
            session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, this._cancellable, (s, res) => {
                try {
                    const bytes = s.send_and_read_finish(res);
                    if (msg.get_status() !== Soup.Status.OK)
                        throw new Error(`HTTP ${msg.get_status()}`);
                    resolve(JSON.parse(new TextDecoder().decode(bytes.get_data())));
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    _stop() {
        if (this._timerId)
            GLib.source_remove(this._timerId);
        this._timerId = 0;
        this._cancellable?.cancel();
        this._cancellable = null;
        this._session?.abort();
        this._session = null;
    }

    destroy() {
        this._onUpdate = null;
        this._ids.forEach(id => this._settings.disconnect(id));
        this._ids = [];
        this._stop();
        this._settings = null;
    }
}
