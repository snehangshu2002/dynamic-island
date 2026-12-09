import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {pushAlert, removeAlertFrom} from '../core/alerts.js';

const SOURCE = 'bluetooth';
const BLUEZ_BUS = 'org.bluez';
const BLUEZ_DEVICE_IFACE = 'org.bluez.Device1';
const BLUEZ_BATTERY_IFACE = 'org.bluez.Battery1';
const UPOWER_BUS = 'org.freedesktop.UPower';
const UPOWER_PATH = '/org/freedesktop/UPower';
const UPOWER_DEVICE_IFACE = 'org.freedesktop.UPower.Device';
const FALLBACK_ICON = 'bluetooth-active-symbolic';

const ICON_MAP = {
    'audio-headphones': 'audio-headphones-symbolic',
    'audio-headset': 'audio-headset-symbolic',
    'audio-card': 'audio-speakers-symbolic',
    'audio-speakers': 'audio-speakers-symbolic',
    'input-mouse': 'input-mouse-symbolic',
    'input-keyboard': 'input-keyboard-symbolic',
    'input-gaming': 'input-gaming-symbolic',
    'input-tablet': 'input-tablet-symbolic',
    'phone': 'phone-symbolic',
    'computer': 'computer-symbolic',
    'camera-photo': 'camera-photo-symbolic',
    'camera-video': 'camera-video-symbolic',
    'printer': 'printer-symbolic',
    'multimedia-player': 'multimedia-player-symbolic',
};

/** Maps a BlueZ Device1 Icon string to a GNOME symbolic icon name. */
export function mapBluetoothIcon(icon) {
    if (!icon || typeof icon !== 'string')
        return FALLBACK_ICON;
    const base = icon.endsWith('-symbolic') ? icon.slice(0, -'-symbolic'.length) : icon;
    return ICON_MAP[base] ?? FALLBACK_ICON;
}

/**
 * Pure helper deciding whether a BlueZ device transition should push an island alert.
 * `prev` and `cur` are `{connected, name, icon, battery}` or `null` when unseen.
 */
export function bluetoothAlertFor(prev, cur) {
    if (!prev || Boolean(prev.connected) === Boolean(cur?.connected))
        return null;
    if (cur?.connected) {
        return {
            icon: mapBluetoothIcon(cur.icon),
            title: cur.name || 'Bluetooth Device',
            detail: cur.battery != null ? `Connected · ${Math.round(cur.battery)}%` : 'Connected',
            tone: 'good',
        };
    }
    if (prev.connected && !cur?.connected) {
        return {
            icon: mapBluetoothIcon(prev.icon),
            title: prev.name || 'Bluetooth Device',
            detail: 'Disconnected',
            tone: 'normal',
        };
    }
    return null;
}

function normalizeMac(value) {
    return typeof value === 'string' ? value.toUpperCase().replace(/_/g, ':') : '';
}

function findUpowerBattery(upowerMap, address, bluezPath) {
    const mac = normalizeMac(address);
    const devToken = mac ? `DEV_${mac.replace(/:/g, '_')}` : '';
    const normPath = normalizeMac(bluezPath);
    for (const dev of upowerMap.values()) {
        if (!dev.present || dev.percent == null)
            continue;
        const serial = normalizeMac(dev.serial);
        const nativePath = normalizeMac(dev.nativePath);
        if (mac && (serial === mac || nativePath.includes(mac)))
            return dev.percent;
        if ((devToken && nativePath.includes(devToken)) || (normPath && nativePath === normPath))
            return dev.percent;
    }
    return null;
}

/**
 * Watches BlueZ devices (and UPower battery fallback) on the system bus and pushes
 * AirPods-style connect/disconnect alerts to the island. No UI here.
 */
export class BluetoothProvider {
    constructor(queue, settings) {
        this._queue = queue;
        this._settings = settings;
        this._devices = new Map();
        this._bluezBatteries = new Map();
        this._upower = new Map();
        this._ready = false;
        this._cancellable = new Gio.Cancellable();
        this._subIds = [];
        try {
            this._bus = Gio.DBus.system;
        } catch (e) {
            console.debug(`dynamic-island: system bus unavailable: ${e.message}`);
            this._bus = null;
            this._ready = true;
            return;
        }

        this._subscribeSignals();
        this._loadUpower();
        this._loadBluez();
    }

    _subscribeSignals() {
        const specs = [
            [BLUEZ_BUS, 'org.freedesktop.DBus.ObjectManager', 'InterfacesAdded', '/', null,
                (_c, _s, _p, _i, _sig, params) => this._ingestObject(...params.recursiveUnpack(), this._ready)],
            [BLUEZ_BUS, 'org.freedesktop.DBus.ObjectManager', 'InterfacesRemoved', '/', null,
                (_c, _s, _p, _i, _sig, params) => this._onInterfacesRemoved(...params.recursiveUnpack())],
            [BLUEZ_BUS, 'org.freedesktop.DBus.Properties', 'PropertiesChanged', null, BLUEZ_DEVICE_IFACE,
                (_c, _s, path, _i, _sig, params) => this._onDevicePropsChanged(path, params.recursiveUnpack()[1])],
            [BLUEZ_BUS, 'org.freedesktop.DBus.Properties', 'PropertiesChanged', null, BLUEZ_BATTERY_IFACE,
                (_c, _s, path, _i, _sig, params) => {
                    const [, changed] = params.recursiveUnpack();
                    if (typeof changed.Percentage === 'number')
                        this._updateBluezBattery(path, changed.Percentage);
                }],
            [UPOWER_BUS, UPOWER_BUS, 'DeviceAdded', UPOWER_PATH, null,
                (_c, _s, _p, _i, _sig, params) => this._fetchUpowerDevice(params.recursiveUnpack()[0])],
            [UPOWER_BUS, UPOWER_BUS, 'DeviceRemoved', UPOWER_PATH, null,
                (_c, _s, _p, _i, _sig, params) => this._upower.delete(params.recursiveUnpack()[0])],
            [UPOWER_BUS, 'org.freedesktop.DBus.Properties', 'PropertiesChanged', null, UPOWER_DEVICE_IFACE,
                (_c, _s, path, _i, _sig, params) => this._onUpowerPropsChanged(path, params.recursiveUnpack()[1])],
        ];
        this._subIds = specs.map(([sender, iface, member, path, arg0, fn]) =>
            this._bus.signal_subscribe(sender, iface, member, path, arg0, Gio.DBusSignalFlags.NONE, fn));
    }

    _loadBluez() {
        this._bus.call(BLUEZ_BUS, '/', 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects',
            null, GLib.VariantType.new('(a{oa{sa{sv}}})'), Gio.DBusCallFlags.NONE, -1,
            this._cancellable, (conn, res) => {
                let objects;
                try {
                    [objects] = conn.call_finish(res).recursiveUnpack();
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.debug(`dynamic-island: BlueZ unavailable: ${e.message}`);
                    this._ready = true;
                    return;
                }
                if (!this._cancellable || this._cancellable.is_cancelled())
                    return;
                for (const [path, ifaces] of Object.entries(objects))
                    this._ingestObject(path, ifaces, false);
                this._ready = true;
            });
    }

    _loadUpower() {
        this._bus.call(UPOWER_BUS, UPOWER_PATH, UPOWER_BUS, 'EnumerateDevices',
            null, GLib.VariantType.new('(ao)'), Gio.DBusCallFlags.NONE, -1,
            this._cancellable, (conn, res) => {
                let paths;
                try {
                    [paths] = conn.call_finish(res).recursiveUnpack();
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.debug(`dynamic-island: UPower enumerate failed: ${e.message}`);
                    return;
                }
                if (this._cancellable && !this._cancellable.is_cancelled())
                    paths.forEach(p => this._fetchUpowerDevice(p));
            });
    }

    _fetchUpowerDevice(path) {
        this._bus.call(UPOWER_BUS, path, 'org.freedesktop.DBus.Properties', 'GetAll',
            new GLib.Variant('(s)', [UPOWER_DEVICE_IFACE]), GLib.VariantType.new('(a{sv})'),
            Gio.DBusCallFlags.NONE, -1, this._cancellable, (conn, res) => {
                try {
                    const [props] = conn.call_finish(res).recursiveUnpack();
                    if (this._cancellable && !this._cancellable.is_cancelled())
                        this._onUpowerPropsChanged(path, props);
                } catch {}
            });
    }

    _onUpowerPropsChanged(path, props) {
        const cur = this._upower.get(path) ?? {present: true, percent: null, serial: '', nativePath: ''};
        if (props.IsPresent !== undefined)
            cur.present = Boolean(props.IsPresent);
        if (typeof props.Percentage === 'number')
            cur.percent = props.Percentage;
        if (typeof props.Serial === 'string')
            cur.serial = props.Serial;
        if (typeof props.NativePath === 'string')
            cur.nativePath = props.NativePath;
        this._upower.set(path, cur);
    }

    _resolveBattery(path, address) {
        if (this._bluezBatteries.has(path))
            return this._bluezBatteries.get(path);
        return findUpowerBattery(this._upower, address, path);
    }

    _updateBluezBattery(path, percent) {
        this._bluezBatteries.set(path, percent);
        const dev = this._devices.get(path);
        if (dev)
            dev.battery = percent;
    }

    _ingestObject(path, ifaces, allowAlert) {
        const batt = ifaces[BLUEZ_BATTERY_IFACE];
        if (batt && typeof batt.Percentage === 'number')
            this._updateBluezBattery(path, batt.Percentage);
        const dev = ifaces[BLUEZ_DEVICE_IFACE];
        if (!dev)
            return;
        const prev = this._devices.get(path) ?? (allowAlert ? {connected: false, name: '', icon: '', battery: null} : null);
        const address = dev.Address ?? prev?.address ?? '';
        const next = {
            connected: Boolean(dev.Connected),
            name: dev.Alias || dev.Name || prev?.name || '',
            icon: dev.Icon || prev?.icon || '',
            battery: this._resolveBattery(path, address),
            address,
        };
        this._devices.set(path, next);
        if (allowAlert)
            this._maybeAlert(prev, next);
    }

    _onInterfacesRemoved(path, ifaceNames) {
        if (ifaceNames.includes(BLUEZ_BATTERY_IFACE)) {
            this._bluezBatteries.delete(path);
            const dev = this._devices.get(path);
            if (dev)
                dev.battery = findUpowerBattery(this._upower, dev.address, path);
        }
        if (ifaceNames.includes(BLUEZ_DEVICE_IFACE)) {
            const prev = this._devices.get(path) ?? null;
            this._devices.delete(path);
            if (this._ready && prev)
                this._maybeAlert(prev, null);
        }
    }

    _onDevicePropsChanged(path, changed) {
        const prev = this._devices.get(path) ?? {connected: false, name: '', icon: '', battery: null, address: ''};
        const address = changed.Address ?? prev.address ?? '';
        const next = {
            connected: changed.Connected !== undefined ? Boolean(changed.Connected) : prev.connected,
            name: changed.Alias || changed.Name || prev.name || '',
            icon: changed.Icon || prev.icon || '',
            battery: this._resolveBattery(path, address),
            address,
        };
        this._devices.set(path, next);
        if (this._ready)
            this._maybeAlert(prev, next);
    }

    _isEnabled() {
        const s = this._settings;
        return s?.settings_schema?.has_key?.('alert-bluetooth') ? s.get_boolean('alert-bluetooth') : true;
    }

    _maybeAlert(prev, cur) {
        const alert = bluetoothAlertFor(prev, cur);
        if (alert && this._isEnabled())
            pushAlert(this._queue, SOURCE, alert);
    }

    destroy() {
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._bus && this._subIds)
            this._subIds.forEach(id => this._bus.signal_unsubscribe(id));
        this._subIds = [];
        this._bus = null;
        this._devices.clear();
        this._bluezBatteries.clear();
        this._upower.clear();
        removeAlertFrom(this._queue, SOURCE);
        this._queue = null;
        this._settings = null;
    }
}
