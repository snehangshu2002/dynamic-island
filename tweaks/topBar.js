import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ForcedHide} from './forcedHide.js';
import {TweakSet} from './tweakSet.js';

// Top bar and calendar tweaks. Checked against GNOME Shell 46: ui/panel.js (statusArea
// 'dateMenu', 'keyboard'; _centerBox/_rightBox) and ui/dateMenu.js (_indicator,
// _eventsItem, _clocksItem, _weatherItem, each re-syncing its own `visible`).

// Hide tweak for an actor looked up lazily: statusArea entries can be missing (e.g. a
// session mode without them), and then the tweak simply does nothing.
function hideTweak(getActor) {
    let hider = null;
    return {
        apply() {
            const actor = getActor();
            if (actor)
                hider = new ForcedHide(actor);
        },
        reset() {
            hider?.restore();
            hider = null;
        },
    };
}

// The clock sits at the top centre, exactly where the island is.
function clockRightTweak() {
    let origin = null;
    return {
        apply() {
            const clock = Main.panel.statusArea.dateMenu?.container;
            const parent = clock?.get_parent();
            const right = Main.panel._rightBox;
            if (!clock || !parent || parent === right)
                return;
            origin = {parent, index: parent.get_children().indexOf(clock)};
            parent.remove_child(clock);
            right.insert_child_at_index(clock, 0);
        },
        reset() {
            const clock = Main.panel.statusArea.dateMenu?.container;
            if (origin && clock?.get_parent() === Main.panel._rightBox) {
                Main.panel._rightBox.remove_child(clock);
                const max = origin.parent.get_n_children();
                origin.parent.insert_child_at_index(clock, Math.min(origin.index, max));
            }
            origin = null;
        },
    };
}

export class TopBarTweaks {
    constructor(settings) {
        const dateMenu = () => Main.panel.statusArea.dateMenu;
        this._set = new TweakSet(settings, {
            'tweak-clock-right': clockRightTweak(),
            // The island shows the time and the calendar now.
            'tweak-hide-clock': hideTweak(() => dateMenu()?.container),
            'tweak-hide-keyboard-indicator': hideTweak(() => Main.panel.statusArea.keyboard?.container),
            'tweak-hide-notification-dot': hideTweak(() => dateMenu()?._indicator),
            'tweak-hide-calendar-events': hideTweak(() => dateMenu()?._eventsItem),
            'tweak-hide-world-clocks': hideTweak(() => dateMenu()?._clocksItem),
            'tweak-hide-calendar-weather': hideTweak(() => dateMenu()?._weatherItem),
        });
    }

    get active() {
        return this._set.active;
    }

    destroy() {
        this._set.destroy();
    }
}
