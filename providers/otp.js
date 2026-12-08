import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Priority} from '../core/activityQueue.js';

// GSConnect's service posts mirrored phone notifications as this GApplication. Checked
// against GSConnect (shell/notification.js uses `source._appId`) and GNOME Shell 46
// ui/notificationDaemon.js (GtkNotificationDaemonAppSource sets `_appId`; its policy is a
// NotificationApplicationPolicy with `.id`).
const GSCONNECT_APP_ID = 'org.gnome.Shell.Extensions.GSConnect';
const ACTIVITY_ID = 'otp';
const SHOW_MS = 30000;

const KEYWORD_RE = /\b(otp|one[\s-]?time|pass\s?code|verification|verify|code|pin|2fa|auth(?:entication)?|login|sign[\s-]?in)\b/gi;
// 4–8 digits not touching other digits or a decimal part; or a 3+3 code split by space/hyphen.
const CANDIDATE_RE = /(?<![\d.,])(\d{3})[ -](\d{3})(?![\d])|(?<![\d.,])(\d{4,8})(?![\d]|[.,]\d)/g;
// Amounts like "Rs 4500", "₹ 1200", "$2000", "INR 999" are not codes.
const CURRENCY_BEFORE_RE = /(?:rs\.?|inr|usd|eur|₹|\$|€|£)\s*$/i;

// Returns the most likely one-time code in `text`, or null. Requires an OTP-ish keyword and
// picks the candidate closest to one. Pure function; never logs.
export function extractOtp(text) {
    if (!text)
        return null;
    const keywords = [...text.matchAll(KEYWORD_RE)].map(m => m.index);
    if (keywords.length === 0)
        return null;

    let best = null, bestDist = Infinity;
    for (const m of text.matchAll(CANDIDATE_RE)) {
        if (CURRENCY_BEFORE_RE.test(text.slice(Math.max(0, m.index - 5), m.index)))
            continue;
        const code = m[3] ?? `${m[1]}${m[2]}`;
        const dist = Math.min(...keywords.map(k => Math.abs(k - m.index)));
        if (dist < bestDist) {
            best = code;
            bestDist = dist;
        }
    }
    return best;
}

function isGsconnect(source) {
    return source?._appId === GSCONNECT_APP_ID || source?.policy?.id === GSCONNECT_APP_ID;
}

// Watches the message tray for GSConnect notifications and pushes an 'otp' activity when one
// contains a code. No UI and no clipboard here. If GSConnect isn't installed, no source ever
// matches and this does nothing. Codes are never logged or stored beyond the activity.
export class OtpProvider {
    constructor(queue) {
        this._queue = queue;
        this._sources = new Map(); // source -> [signal ids]
        this._tray = Main.messageTray;

        this._trayId = this._tray.connect('source-added', (_t, source) => this._watch(source));
        for (const source of this._tray.getSources())
            this._watch(source);
    }

    _watch(source) {
        if (!isGsconnect(source) || this._sources.has(source))
            return;
        const ids = [
            source.connect('notification-added', (_s, n) => this._onNotification(source, n)),
            source.connect('destroy', () => this._unwatch(source)),
        ];
        this._sources.set(source, ids);
    }

    _unwatch(source) {
        const ids = this._sources.get(source);
        if (!ids)
            return;
        ids.forEach(id => source.disconnect(id));
        this._sources.delete(source);
    }

    _onNotification(source, notification) {
        let code = null;
        try {
            code = extractOtp(`${notification.title ?? ''}\n${notification.body ?? ''}`);
        } catch (e) {
            // Deliberately no notification text or code in the log.
            console.warn('dynamic-island: OTP check failed');
        }
        if (!code)
            return;
        this._queue.push({
            id: ACTIVITY_ID,
            source: 'otp',
            priority: Priority.OTP,
            view: 'otp',
            data: {
                code,
                app: notification.title ?? '',
                origin: source.title ?? 'Phone',
            },
            timeoutMs: SHOW_MS,
            sticky: false,
        });
    }

    // For the view's dismiss/copied action.
    dismiss() {
        this._queue?.remove(ACTIVITY_ID);
    }

    destroy() {
        this._tray.disconnect(this._trayId);
        for (const source of [...this._sources.keys()])
            this._unwatch(source);
        this._queue.remove(ACTIVITY_ID);
        this._queue = null;
        this._tray = null;
    }
}

OtpProvider.extractOtp = extractOtp;
