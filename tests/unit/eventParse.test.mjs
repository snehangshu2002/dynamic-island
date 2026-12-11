// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node tests/unit/eventParse.test.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The extension's files are .js ES modules without a package.json, which node would read as
// CommonJS; loading the source through a data: URL runs it as the ES module it is.
const source = readFileSync(new URL('../../core/eventParse.js', import.meta.url), 'utf8');
const {formatTime, parse} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const read = text => {
    const p = parse(text);
    assert.ok(p, `a title in "${text}"`);
    return [p.title, p.start === null ? null : formatTime(p.start), p.end === null ? null : formatTime(p.end)];
};

const cases = [
    ['Dinner 8pm', ['Dinner', '20:00', null]],
    ['Dinner 8:00 pm', ['Dinner', '20:00', null]],
    ['DINNER 08.00 PM', ['DINNER', '20:00', null]],
    ['Gym at 7pm', ['Gym', '19:00', null]],
    ['Gym 7 pm', ['Gym', '19:00', null]],
    ['Lunch 13:00', ['Lunch', '13:00', null]],
    ['12.30 lunch', ['lunch', '12:30', null]],
    ['Midnight snack 12am', ['Midnight snack', '00:00', null]],
    ['Dinner 1930', ['Dinner', '19:30', null]],
    ['Rapat jam 14', ['Rapat', '14:00', null]],
    ['Standup 9:00-9:15', ['Standup', '09:00', '09:15']],
    ['Standup 9:00 - 9:15', ['Standup', '09:00', '09:15']],
    ['Class 9-10am', ['Class', '09:00', '10:00']],
    ['Dinner 7-9pm', ['Dinner', '19:00', '21:00']],
    ['Lunch 11-1pm', ['Lunch', '11:00', '13:00']],
    ['Workshop 13:00 to 17:00', ['Workshop', '13:00', '17:00']],
    ['Shift 1800 - 2200', ['Shift', '18:00', '22:00']],
    ['Late 22:00-01:00', ['Late', '22:00', null]],
    ['Holiday', ['Holiday', null, null]],
    ['Buy 3 apples', ['Buy 3 apples', null, null]],
    ['Buy 1-2 apples', ['Buy 1-2 apples', null, null]],
    ['Season 2023-2024', ['Season 2023-2024', null, null]],
    ['Release v1.2', ['Release v1.2', null, null]],
    ['Reunion 2015', ['Reunion 2015', null, null]],
    ['Room 1234 meeting', ['Room 1234 meeting', null, null]],
    ['Score 25:99', ['Score 25:99', null, null]],
    ['Meet 10:00 then 11:00', ['Meet then 11:00', '10:00', null]],
];
for (const [text, want] of cases)
    assert.deepEqual(read(text), want, text);

for (const text of ['  ', '', '10:00', 'at 9pm'])
    assert.equal(parse(text), null, `no title in "${text}"`);

console.log(`eventParse: ${cases.length + 4} checks passed`);
