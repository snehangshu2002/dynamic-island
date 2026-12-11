// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
// Adapted for Dynamic Island: trimmed to what providers/call.js uses.

// Telling a call app or a web call's window apart by names and titles. Pure: needs nothing of
// GNOME, so it can be tested anywhere.

/** Call services named in window titles, for calls in a browser. */
const SERVICES = [
    [/google meet|\bmeet\b/i, 'Google Meet'],
    [/whatsapp/i, 'WhatsApp'],
    [/telegram/i, 'Telegram'],
    [/discord/i, 'Discord'],
    [/zoom/i, 'Zoom'],
    [/microsoft teams|\bteams\b/i, 'Microsoft Teams'],
    [/jitsi/i, 'Jitsi Meet'],
    [/slack/i, 'Slack'],
    [/messenger/i, 'Messenger'],
    [/signal/i, 'Signal'],
    [/skype/i, 'Skype'],
    [/webex/i, 'Webex'],
];

/** A title showing a call under way, not only the service: a Meet code ("kgm-mwyq-mge"), or the words. */
const IN_CALL = [/\b[a-z]{3}-[a-z]{4}-[a-z]{3}\b/, /\b(call|calling|meeting|huddle)\b/i];

/** Names a voice engine gives the microphone stream in place of its app's ("WEBRTC VoiceEngine", Discord's). */
const ENGINE_NAMES = /webrtc|voice ?engine/i;

/** Apps made for calls, by their names or ids: holding the microphone, they are in one (or recording a voice
 * note). Anything else that holds it (dictation, a voice assistant, a recorder) is no call. */
const CALL_APPS = /discord|vesktop|webcord|legcord|armcord|zoom|slack|teams|skype|telegram|signal|whatsapp|zapzap|whatsie|wasistlos|\belement\b|mumble|teamspeak|jitsi|webex|viber|jami|linphone|org\.gnome\.calls|ferdium|rambox|beeper|mattermost|rocket\.chat|\bwire\b|nextcloud|caprine|\bdino\b|nheko|neochat|zoiper/i;

/** Browsers, whose tabs hold web calls (Meet, Zoom, Teams on the web...). */
export const BROWSERS = /chrom|firefox|brave|edge|vivaldi|opera|epiphany|librewolf|zen/i;

/** Whether a microphone stream's name is its voice engine's, not its app's. */
export function isEngineName(name) {
    return ENGINE_NAMES.test(name ?? '');
}

/** Whether an app named `name` (or with id `id`) is made for calls. */
export function isCallApp(name, id) {
    return CALL_APPS.test(name ?? '') || CALL_APPS.test(id ?? '');
}

/** The call service a window title names, or null. */
export function serviceOf(title) {
    return SERVICES.find(([pattern]) => pattern.test(title ?? ''))?.[1] ?? null;
}

/** Whether a browser's `windows` ({title, focused}) show a web call: one on a call service's page that shows a
 * call under way, or was in front as the microphone opened (`focused`). WhatsApp Web open behind is none. */
export function webCallShown(windows) {
    return windows.some(({title, focused}) => Boolean(serviceOf(title)) &&
        (focused || IN_CALL.some(pattern => pattern.test(title))));
}

/** Of `windows` ({title, focused}, most recently used first), the index of the one a call that just began is
 * in, or -1 when none names a service. A title showing a call under way comes first, then the window in
 * front, then the most recently used. */
export function callWindowIndex(windows) {
    let best = -1, bestScore = 0;
    windows.forEach(({title, focused}, index) => {
        if (!serviceOf(title))
            return;
        const score = 1 + (IN_CALL.some(pattern => pattern.test(title)) ? 4 : 0) + (focused ? 2 : 0);
        if (score > bestScore) {
            best = index;
            bestScore = score;
        }
    });
    return best;
}
