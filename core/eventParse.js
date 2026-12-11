// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
//
// Port of the event-text parser in Isle's crates/isle-core/src/calendar.rs.
// Pure (no GNOME imports), so tests/unit/eventParse.test.mjs runs it with plain node.

const MAX_TITLE_CHARS = 200;
// Words that may come before a time ("at 9", "jam 14.00") and are dropped with it.
const BEFORE_TIME = ['at', '@', 'from', 'jam', 'pukul', 'pkl', 'dari', 'mulai'];
// Words between the start and end of a range.
const RANGE_WORDS = ['-', '–', '—', 'to', 'until', 'till', 'sampai', 'hingga', 's/d'];

const isDigits = s => /^[0-9]+$/.test(s);

// Minutes after midnight for "13:30", "13.30", "1:30pm", "1pm", "12am", a bare hour ("13")
// when bareOk, or four digits ("1330") when fourOk. null when the text is not a time.
function clock(text, bareOk, fourOk) {
    let digits = text;
    let meridiem = null;
    if (text.endsWith('am')) {
        digits = text.slice(0, -2);
        meridiem = 'am';
    } else if (text.endsWith('pm')) {
        digits = text.slice(0, -2);
        meridiem = 'pm';
    }
    let hour;
    let minute = null;
    const sep = digits.search(/[:.]/);
    if (sep >= 0) {
        hour = digits.slice(0, sep);
        minute = digits.slice(sep + 1);
        if (minute.length !== 2)
            return null;
    } else if (fourOk && digits.length === 4 && isDigits(digits)) {
        hour = digits.slice(0, 2);
        minute = digits.slice(2);
    } else {
        hour = digits;
    }
    if (!hour || hour.length > 2 || !isDigits(hour))
        return null;
    if (minute === null && meridiem === null && !bareOk)
        return null;
    let min = 0;
    if (minute !== null) {
        if (!isDigits(minute))
            return null;
        min = Number(minute);
    }
    let h = Number(hour);
    if (meridiem) {
        if (h < 1 || h > 12)
            return null;
        h = (h % 12) + (meridiem === 'pm' ? 12 : 0);
    } else if (h > 23) {
        return null;
    }
    return min < 60 ? h * 60 + min : null;
}

// A time (or a range written as one word, "9-10am") starting at word i, {start, end, words}.
// A bare hour counts only when bareOk.
function timeAt(all, i, bareOk) {
    if (i >= all.length)
        return null;
    const word = all[i].toLowerCase().replace(/[,;]+$/, '');
    const next = all[i + 1]?.toLowerCase();
    const suffix = next === 'am' || next === 'pm' ? next : null;
    const text = suffix ? word + suffix : word;
    const words = suffix ? 2 : 1;
    // "1800" as 18:00: where a bare hour is, or last ("Dinner 1930", "Shift 1800 - 2200"), but
    // not a year ("Reunion 2015") or a number in the title ("Room 1234 meeting").
    const after = all[i + words]?.toLowerCase();
    const last = after === undefined || RANGE_WORDS.includes(after);
    const n = isDigits(text) ? Number(text) : NaN;
    const fourOk = bareOk || (last && !Number.isNaN(n) && !(n >= 2000 && n < 2060) && n % 5 === 0);

    // A range in one word: "9:00-9:15", "9-10am", "14.00–15.30"; not "1-2".
    const dash = text.search(/[-–—]/);
    if (dash >= 0) {
        const first = text.slice(0, dash);
        const second = text.slice(dash + 1);
        const precise = part => /[:.]/.test(part) || part.endsWith('m');
        if (!first || !second || !(precise(first) || precise(second)))
            return null;
        const end = clock(second, true, false);
        if (end === null)
            return null;
        // "7-9pm": the end's am/pm goes for the start too, unless that puts the start after
        // the end ("11-1pm").
        const meridiem = ['am', 'pm'].find(m => second.endsWith(m));
        let start;
        if (meridiem && !first.endsWith('m')) {
            const withSuffix = clock(first + meridiem, true, false);
            start = withSuffix !== null && withSuffix < end ? withSuffix : clock(first, true, false);
        } else {
            start = clock(first, true, false);
        }
        return start === null ? null : {start, end, words};
    }
    const start = clock(text, bareOk, fourOk);
    return start === null ? null : {start, end: null, words};
}

// "Dinner 8:00 pm", "Standup 9:00-9:15", "Gym at 7pm", "Holiday" (all day): the first time
// found, the rest as the title. Returns {title, start, end} (minutes after midnight, or null),
// or null when no title is left.
export function parse(text) {
    const words = String(text ?? '').split(/\s+/).filter(Boolean);
    let start = null;
    let end = null;
    const used = words.map(() => false);

    for (let i = 0; i < words.length; i++) {
        const afterWord = i > 0 && BEFORE_TIME.includes(words[i - 1].toLowerCase());
        const found = timeAt(words, i, afterWord);
        if (!found)
            continue;
        let last = found.end;
        let next = i + found.words;
        if (last === null && next < words.length && RANGE_WORDS.includes(words[next].toLowerCase())) {
            const second = timeAt(words, next + 1, true);
            if (second && second.end === null) {
                last = second.start;
                next += 1 + second.words;
            }
        }
        start = found.start;
        // An end before the start is not meant as one.
        end = last !== null && last > found.start ? last : null;
        const from = afterWord ? i - 1 : i;
        for (let k = from; k < next; k++)
            used[k] = true;
        break;
    }

    const title = words.filter((_, k) => !used[k]).join(' ')
        .replace(/^[,\-\s]+|[,\-\s]+$/g, '');
    if (!title)
        return null;
    return {title: Array.from(title).slice(0, MAX_TITLE_CHARS).join(''), start, end};
}

// Minutes after midnight as "HH:MM".
export function formatTime(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// 'YYYY-MM-DD', the key events are stored and looked up by (month is 1-12).
export function dayKey(year, month, day) {
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// The same for a GLib.DateTime.
export function dayKeyOf(dt) {
    return dayKey(dt.get_year(), dt.get_month(), dt.get_day_of_month());
}
