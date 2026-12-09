import {Priority} from './activityQueue.js';

// All small system alerts share one activity id: a new alert replaces the one on screen
// instead of queueing behind it, which is what you want for "Caps Lock on" → "off".
export const ALERT_ID = 'alert';
const ALERT_TIMEOUT_MS = 2000;

// alert: {icon: icon name or Gio.Icon, title, detail?, tone?: 'normal' | 'good' | 'warn'}
export function pushAlert(queue, source, {icon, title, detail = '', tone = 'normal'}) {
    queue?.push({
        id: ALERT_ID,
        source,
        priority: Priority.ALERT,
        view: 'alert',
        data: {icon, title, detail, tone},
        timeoutMs: ALERT_TIMEOUT_MS,
        sticky: false,
    });
}

// Only clears the alert if it is still this provider's; another provider's newer alert stays.
export function removeAlertFrom(queue, source) {
    if (queue?.all.some(a => a.id === ALERT_ID && a.source === source))
        queue.remove(ALERT_ID);
}
