// Pure helpers: no actors, no I/O.

const KIB = 1024;
const MIB = KIB * 1024;
const GIB = MIB * 1024;

export const NO_VALUE = '–';

function num(value) {
    return value >= 100 ? Math.round(value).toString() : value.toFixed(1);
}

export function formatRate(bytesPerSec) {
    if (bytesPerSec === null || bytesPerSec === undefined)
        return NO_VALUE;
    if (bytesPerSec < KIB)
        return `${Math.round(bytesPerSec)} B/s`;
    if (bytesPerSec < MIB)
        return `${num(bytesPerSec / KIB)} kB/s`;
    return `${num(bytesPerSec / MIB)} MB/s`;
}

function formatGiB(bytes) {
    return num(bytes / GIB);
}

// "6.2 / 15.4 GiB": one unit for both numbers keeps the row short.
export function formatUsage(used, total) {
    return `${formatGiB(used)} / ${formatGiB(total)} GiB`;
}

export function formatMem(bytes) {
    if (bytes >= GIB)
        return `${num(bytes / GIB)} GiB`;
    return `${Math.round(bytes / MIB)} MiB`;
}

export function formatUptime(sec) {
    const minutes = Math.floor(sec / 60);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const mins = minutes % 60;
    if (days > 0)
        return `${days} d ${hours} h`;
    if (hours > 0)
        return `${hours} h ${mins} m`;
    return `${mins} m`;
}

// Seconds as "m:ss", or "h:mm:ss" from an hour on.
export function formatClock(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return h > 0 ? `${h}:${m}:${ss}` : `${Number(m)}:${ss}`;
}

// Like formatClock, but a bare "12s" under a minute.
export function formatDuration(sec) {
    return sec < 60 ? `${Math.max(0, Math.floor(sec))}s` : formatClock(sec);
}

export function formatPercent(value) {
    return value === null || value === undefined ? NO_VALUE : `${Math.round(value)}%`;
}

export function formatTemp(celsius) {
    return celsius === null || celsius === undefined ? NO_VALUE : `${Math.round(celsius)}°C`;
}

// Notification age relative to now (both unix seconds).
export function formatAge(nowSec, thenSec) {
    const diff = Math.max(0, nowSec - thenSec);
    if (diff < 60)
        return 'just now';
    if (diff < 3600)
        return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400)
        return `${Math.floor(diff / 3600)} h ago`;
    const days = Math.floor(diff / 86400);
    return days === 1 ? 'yesterday' : `${days} d ago`;
}

export function toneFor(percent) {
    if (percent >= 90)
        return 'crit';
    if (percent >= 75)
        return 'warn';
    return 'normal';
}
