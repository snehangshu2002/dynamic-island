import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {TweakSet} from './tweakSet.js';

// Moves every indicator in the top bar's right box into the island dashboard's tray row,
// except Quick Settings, the clock and the screen recording/sharing indicators, so the
// right side of the bar keeps only the Wi-Fi/sound/battery button. Indicators added later (app tray icons appear whenever an
// app starts) follow them. Checked against GNOME Shell 46 ui/panel.js: indicators are
// `statusArea[role].container` children of `Main.panel._rightBox`, added with
// insert_child_at_index.
// Clutter shows an actor whenever it gets a parent (show-on-set-parent), which would bring back
// indicators their owner hid on purpose (Search Light with its panel icon turned off), so the
// move keeps the actor's own visibility.
function reparent(actor, box, index = -1) {
    const showOnParent = actor.show_on_set_parent;
    actor.show_on_set_parent = false;
    actor.get_parent()?.remove_child(actor);
    if (index < 0)
        box.add_child(actor);
    else
        box.insert_child_at_index(actor, index);
    actor.show_on_set_parent = showOnParent;
}

function trayTweak(getTrayBox) {
    let moved = [];        // [{actor, index}] in original order
    let addedId = 0;
    let idleId = 0;

    // Screen recording / sharing indicators are privacy signals: they must stay visible in
    // the bar, never tucked away inside a closed dashboard.
    const keep = () => ['quickSettings', 'dateMenu', 'screenRecording', 'screenSharing']
        .map(role => Main.panel.statusArea[role]?.container)
        .filter(Boolean);

    const moveAll = () => {
        const trayBox = getTrayBox();
        const right = Main.panel._rightBox;
        if (!trayBox || !right)
            return;
        const kept = keep();
        right.get_children().forEach((actor, index) => {
            if (kept.includes(actor))
                return;
            // Already moved once but back in the bar: its owner re-added it (Panel
            // _addToPanelBox re-parents into the right box, as AppIndicator icons and
            // extensions that re-apply their position do). Move it again, keeping the
            // original slot for restore.
            if (!moved.some(m => m.actor === actor)) {
                // Drop the entry if the owning extension/app destroys the indicator while moved.
                const destroyId = actor.connect('destroy', () => {
                    const i = moved.findIndex(m => m.actor === actor);
                    if (i !== -1)
                        moved.splice(i, 1);
                });
                moved.push({actor, index, destroyId});
            }
            reparent(actor, trayBox);
        });
    };

    return {
        apply() {
            moveAll();
            // Moving actors inside 'child-added' would re-enter the box's own bookkeeping,
            // so newcomers are moved on the next idle.
            addedId = Main.panel._rightBox.connect('child-added', () => {
                if (!idleId) {
                    idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                        idleId = 0;
                        moveAll();
                        return GLib.SOURCE_REMOVE;
                    });
                }
            });
        },
        reset() {
            if (addedId && Main.panel._rightBox)
                Main.panel._rightBox.disconnect(addedId);
            if (idleId)
                GLib.source_remove(idleId);
            addedId = idleId = 0;
            const right = Main.panel._rightBox;
            const toRestore = moved.slice().sort((a, b) => a.index - b.index);
            moved = [];
            for (const {actor, index, destroyId} of toRestore) {
                try {
                    if (destroyId)
                        actor.disconnect(destroyId);
                } catch {
                    // Actor may already be finalized.
                }
                let parent = null;
                try {
                    parent = actor.get_parent();
                } catch {
                    continue;
                }
                // An indicator destroyed meanwhile (its extension turned off) has no parent.
                if (!parent || !right)
                    continue;
                reparent(actor, right, Math.min(index, right.get_n_children()));
            }
        },
    };
}

export class TrayTweaks {
    constructor(settings, getTrayBox) {
        this._set = new TweakSet(settings, {
            'tweak-tray-in-island': trayTweak(getTrayBox),
        });
    }

    get active() {
        return this._set.active;
    }

    destroy() {
        this._set.destroy();
    }
}
