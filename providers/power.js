import Gio from 'gi://Gio';

import {pushAlert, removeAlertFrom} from '../core/alerts.js';

const SOURCE = 'power';
const LOW_LEVELS = [20, 10];

// Same object GNOME Shell 46's ui/status/system.js reads for the battery indicator.
const BUS_NAME = 'org.freedesktop.UPower';
const OBJECT_PATH = '/org/freedesktop/UPower/devices/DisplayDevice';
const DeviceProxy = Gio.DBusProxy.makeProxyWrapper(`
<node>
  <interface name="org.freedesktop.UPower.Device">
    <property name="IsPresent" type="b" access="read"/>
    <property name="Percentage" type="d" access="read"/>
    <property name="State" type="u" access="read"/>
  </interface>
</node>`);

// UPower DeviceState values.
const State = Object.freeze({
    CHARGING: 1,
    DISCHARGING: 2,
    EMPTY: 3,
    FULLY_CHARGED: 4,
    PENDING_CHARGE: 5,
    PENDING_DISCHARGE: 6,
});
const ON_MAINS = [State.CHARGING, State.FULLY_CHARGED, State.PENDING_CHARGE];
const ON_BATTERY = [State.DISCHARGING, State.EMPTY, State.PENDING_DISCHARGE];

function batteryIcon(percent, charging) {
    const level = Math.min(100, 10 * Math.floor(percent / 10));
    return `battery-level-${level}${charging ? '-charging' : ''}-symbolic`;
}

// Decides which alert, if any, a change from `prev` to `cur` ({present, percent, state})
// deserves. Pure, so every case can be tested without a real battery or charger.
// The first reading after enable (prev null) never alerts: nothing *changed*.
export function powerAlertFor(prev, cur) {
    if (!prev || !cur?.present || !prev.present)
        return null;
    const percent = Math.round(cur.percent);
    const detail = `${percent}%`;

    if (ON_BATTERY.includes(prev.state) && ON_MAINS.includes(cur.state))
        return {icon: batteryIcon(percent, true), title: 'Charging', detail, tone: 'good'};
    if (ON_MAINS.includes(prev.state) && ON_BATTERY.includes(cur.state))
        return {icon: batteryIcon(percent, false), title: 'On battery', detail};
    if (cur.state === State.FULLY_CHARGED && prev.state !== State.FULLY_CHARGED)
        return {icon: 'battery-level-100-charged-symbolic', title: 'Fully charged', detail, tone: 'good'};
    // A battery the driver can't read shows up as 0% (upowerd logs "-nan"); a real one is
    // off long before 0%, so 0 is never treated as "low".
    if (ON_BATTERY.includes(cur.state) && cur.percent > 0 &&
        LOW_LEVELS.some(level => prev.percent > level && cur.percent <= level))
        return {icon: batteryIcon(percent, false), title: 'Battery low', detail, tone: 'warn'};
    return null;
}

// Charger plugged/unplugged, fully charged, battery crossing 20% and 10%. Desktops without
// a battery report IsPresent false and never alert. No UI here.
export class PowerProvider {
    constructor(queue, settings) {
        this._queue = queue;
        this._settings = settings;
        this._last = null;
        this._cancellable = new Gio.Cancellable();
        this._proxy = null;
        this._changedId = 0;
        new DeviceProxy(Gio.DBus.system, BUS_NAME, OBJECT_PATH, (proxy, error) => {
            if (error) {
                // No UPower (some VMs/containers): the feature stays quiet.
                if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.debug(`dynamic-island: UPower unavailable: ${error.message}`);
                return;
            }
            if (!this._cancellable || this._cancellable.is_cancelled())
                return;
            this._proxy = proxy;
            this._last = this._read();
            this._changedId = proxy.connect('g-properties-changed', () => this._onChanged());
        }, this._cancellable);
    }

    _read() {
        const p = this._proxy;
        return {present: Boolean(p.IsPresent), percent: p.Percentage ?? 0, state: p.State ?? 0};
    }

    _onChanged() {
        const cur = this._read();
        const alert = powerAlertFor(this._last, cur);
        this._last = cur;
        if (alert && this._settings.get_boolean('alert-power'))
            pushAlert(this._queue, SOURCE, alert);
    }

    destroy() {
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._proxy && this._changedId)
            this._proxy.disconnect(this._changedId);
        this._proxy = null;
        removeAlertFrom(this._queue, SOURCE);
        this._queue = null;
        this._settings = null;
    }
}
