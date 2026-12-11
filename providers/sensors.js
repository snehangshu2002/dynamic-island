// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
//
// GPU busy % and CPU temperature for the System tab. Sensor discovery (which sysfs file
// reports what) follows Isle's systemMonitor.js; the reader is written for this provider.
// All reads are async and go through the `read(path)` function the owner passes in (text or
// null), so cancellation stays with the owner. No UI here, and no nvidia-smi: running a
// helper binary every 2 s is not worth it.

import GLib from 'gi://GLib';

const CARDS = 10;
const HWMONS = 16;
const range = n => Array.from({length: n}, (_, i) => i);

// Pure parsers, exported so tests can feed them canned text.

// A DRM sysfs file such as AMD's gpu_busy_percent -> 0..100, or null.
export function parseGpuBusy(text) {
    if (typeof text !== 'string')
        return null;
    const m = /-?\d+(?:\.\d+)?/.exec(text);
    return m ? Math.min(100, Math.max(0, Math.round(Number(m[0])))) : null;
}

// A counter file holding one whole number, or null.
export function parseCounter(text) {
    const m = typeof text === 'string' ? /^\s*(\d+)\s*$/.exec(text) : null;
    return m ? Number(m[1]) : null;
}

// Use (0..100) from two readings of Intel's sleep counter (ms) `ms` apart: the time the GPU
// was not asleep. Null when the counter went backwards (driver reloaded) or no time passed.
export function idleBusy(previous, current, ms) {
    if (!(ms > 0))
        return null;
    const slept = current - previous;
    return slept < 0 ? null : Math.min(100, Math.max(0, Math.round((1 - slept / ms) * 100)));
}

// hwmon/thermal files hold thousandths of a degree. A reading of 0 or below, or one past what
// silicon survives, is a broken sensor, not a temperature.
export function parseTemperature(text) {
    const value = parseCounter(text);
    if (value === null)
        return null;
    const degrees = Math.round(value / 1000);
    return degrees > 0 && degrees < 150 ? degrees : null;
}

const HWMON_CPU = ['coretemp', 'k10temp', 'zenpower', 'cpu_thermal', 'cpu-thermal'];
const THERMAL_CPU = ['x86_pkg_temp', 'cpu-thermal', 'cpu_thermal', 'soc_thermal', 'cpuss0-thermal'];
// The labels of the package-wide reading: Intel's "Package id 0", AMD's "Tctl".
const PACKAGE_LABEL = /^(package id 0|tctl)$/i;

// First index whose name is the best (earliest) of `wanted`, or -1.
export function pickSensor(names, wanted) {
    for (const want of wanted) {
        const i = names.findIndex(n => typeof n === 'string' && n.trim().toLowerCase() === want);
        if (i >= 0)
            return i;
    }
    return -1;
}

export class SensorReader {
    constructor(read) {
        this._read = read;
        this._gpu = {source: null, probed: false};
        this._tempPath = null;
        this._tempProbed = false;
        this._prevSlept = null;
    }

    // Looks again for sensors that were missing (a driver loaded, a card plugged in) and
    // forgets counters from before a pause.
    rearm() {
        if (!this._gpu.source)
            this._gpu.probed = false;
        if (!this._tempPath)
            this._tempProbed = false;
        this._prevSlept = null;
    }

    // Percent 0..100, or null while unsupported (or while Intel's counter has no baseline yet).
    async readGpu() {
        if (!this._gpu.source) {
            if (this._gpu.probed)
                return null;
            const source = await this._probeGpu();
            this._gpu = {source, probed: true};
            if (!source)
                return null;
        }
        const {kind, path} = this._gpu.source;
        const text = await this._read(path);
        if (kind === 'busy') {
            const percent = parseGpuBusy(text);
            if (percent === null)
                this._gpu = {source: null, probed: false};
            return percent;
        }
        const slept = parseCounter(text);
        const at = GLib.get_monotonic_time() / 1000;
        if (slept === null) {
            this._gpu = {source: null, probed: false};
            return null;
        }
        const before = this._prevSlept;
        this._prevSlept = {slept, at};
        return before ? idleBusy(before.slept, slept, at - before.at) : null;
    }

    // AMD's busy file first, then Intel's sleep counter (i915 new and old places).
    async _probeGpu() {
        const firstReadable = async (paths, parse) => {
            const texts = await Promise.all(paths.map(p => this._read(p)));
            return paths.find((_p, i) => parse(texts[i]) !== null) ?? null;
        };
        const busy = await firstReadable(
            range(CARDS).map(i => `/sys/class/drm/card${i}/device/gpu_busy_percent`), parseGpuBusy);
        if (busy)
            return {kind: 'busy', path: busy};
        const idle = await firstReadable(range(CARDS).flatMap(i => [
            `/sys/class/drm/card${i}/gt/gt0/rc6_residency_ms`,
            `/sys/class/drm/card${i}/power/rc6_residency_ms`,
        ]), parseCounter);
        return idle ? {kind: 'idle', path: idle} : null;
    }

    // CPU package temperature in whole degrees C, or null.
    async readTemp() {
        if (!this._tempPath) {
            if (this._tempProbed)
                return null;
            this._tempPath = await this._probeTemp();
            this._tempProbed = true;
            if (!this._tempPath)
                return null;
        }
        const degrees = parseTemperature(await this._read(this._tempPath));
        if (degrees === null) {
            this._tempPath = null;
            this._tempProbed = false;
        }
        return degrees;
    }

    async _names(pattern) {
        return Promise.all(range(HWMONS).map(i => this._read(pattern(i))));
    }

    // CPU hwmon (Intel coretemp, AMD k10temp), preferring the package-wide reading; else the
    // CPU thermal zone (x86_pkg_temp, ARM boards); else the first thermal zone that reads.
    async _probeTemp() {
        const names = await this._names(i => `/sys/class/hwmon/hwmon${i}/name`);
        const hw = pickSensor(names, HWMON_CPU);
        if (hw >= 0) {
            const base = `/sys/class/hwmon/hwmon${hw}`;
            const labels = await Promise.all(range(8).map(i => this._read(`${base}/temp${i + 1}_label`)));
            const packed = labels.findIndex(l => l !== null && PACKAGE_LABEL.test(l.trim()));
            // temp1 is the package/Tctl reading on both drivers when labels are missing.
            return `${base}/temp${packed >= 0 ? packed + 1 : 1}_input`;
        }
        const types = await Promise.all(range(HWMONS).map(i => this._read(`/sys/class/thermal/thermal_zone${i}/type`)));
        const zone = pickSensor(types, THERMAL_CPU);
        if (zone >= 0)
            return `/sys/class/thermal/thermal_zone${zone}/temp`;
        const first = types.findIndex(t => t !== null);
        return first >= 0 ? `/sys/class/thermal/thermal_zone${first}/temp` : null;
    }
}
