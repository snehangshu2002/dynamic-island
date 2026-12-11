// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: XDG_DATA_HOME=$(mktemp -d) gjs -m tests/unit/localEvents.test.js
// (plain gjs, no shell: the local event store only needs GLib and Gio.)
import GLib from 'gi://GLib';
import {LocalEvents} from '../../providers/localEvents.js';

const loop = new GLib.MainLoop(null, false);
const check = (cond, msg) => {
    if (!cond)
        throw new Error(`FAILED: ${msg}`);
};
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

(async () => {
    let changes = 0;
    const store = new LocalEvents(() => changes++);
    await wait(200);
    const a = store.add('2030-05-01', 'Dinner 8pm');
    const b = store.add('2030-05-01', 'Holiday');
    const c = store.add('2030-05-02', 'Standup 9:00-9:15');
    check(a && b && c, 'adds return events');
    check(store.add('2030-02-31', 'x') === null, 'bad date refused');
    check(store.add('2030-05-01', '10:00') === null, 'no title refused');
    check(store.eventsOn('2030-05-01').map(e => e.title).join() === 'Holiday,Dinner', 'all-day first, then by time');
    check([...store.busyDays(2030, 5)].sort().join() === '1,2', 'busy days');
    check(changes > 0, 'change callback fired');
    await wait(900);
    store.destroy();

    let loaded = 0;
    const again = new LocalEvents(() => loaded++);
    await wait(300);
    check(again.eventsOn('2030-05-02')[0]?.end === '09:15', 'events reload from the file');
    check(again.remove(again.eventsOn('2030-05-01')[0].id), 'remove');
    check(again.eventsOn('2030-05-01').length === 1, 'one left');
    again.destroy();
    // The flush on destroy is async and outlives the object, as it does across a disable.
    await wait(300);
    const third = new LocalEvents(() => {});
    await wait(300);
    check(third.eventsOn('2030-05-01').length === 1, 'the delete was flushed by destroy');
    third.destroy();
    print(`localEvents: all checks passed (data dir ${GLib.get_user_data_dir()})`);
    loop.quit();
})().catch(e => {
    printerr(e.message);
    loop.quit();
});
loop.run();
