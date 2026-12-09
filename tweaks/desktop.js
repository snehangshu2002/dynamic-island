import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {BackgroundMenu} from 'resource:///org/gnome/shell/ui/backgroundMenu.js';
import {ControlsState} from 'resource:///org/gnome/shell/ui/overviewControls.js';
import {WorkspaceSwitcherPopup} from 'resource:///org/gnome/shell/ui/workspaceSwitcherPopup.js';

import {TweakSet} from './tweakSet.js';

// Desktop and overview tweaks. Checked against GNOME Shell 46: ui/layout.js (startup
// animation reads Main.sessionMode.hasOverview), ui/workspaceSwitcherPopup.js (display()),
// ui/backgroundMenu.js (BackgroundMenu.open), ui/overviewControls.js (the 'overlay-key'
// handler that shifts to the app grid on a second press), ui/overview.js (searchEntry),
// ui/windowAttentionHandler.js ('window-demands-attention' / 'window-marked-urgent').

const SPEEDS = Object.freeze({fast: 0.8, faster: 0.6, fastest: 0.2});
const A11Y_SCHEMA = 'org.gnome.desktop.a11y.keyboard';

// Replaces a prototype method while applied; reset puts the exact original back.
function patchTweak(proto, name, replacement) {
    let original = null;
    return {
        apply() {
            original = proto[name];
            proto[name] = replacement;
        },
        reset() {
            if (original)
                proto[name] = original;
            original = null;
        },
    };
}

// Only meaningful while the shell is starting up at login; turning it on later does
// nothing until the next login.
function startOnDesktopTweak() {
    let startupId = 0;
    let hadOverview = null;
    const restore = () => {
        if (startupId)
            Main.layoutManager.disconnect(startupId);
        startupId = 0;
        if (hadOverview !== null)
            Main.sessionMode.hasOverview = hadOverview;
        hadOverview = null;
    };
    return {
        apply() {
            if (!Main.layoutManager._startingUp)
                return;
            hadOverview = Main.sessionMode.hasOverview;
            Main.sessionMode.hasOverview = false;
            Main.overview._overview.controls._stateAdjustment.value = ControlsState.HIDDEN;
            startupId = Main.layoutManager.connect('startup-complete', restore);
        },
        reset: restore,
    };
}

// GNOME's handler opens the overview and, on a quick second press, shifts to the app grid.
// Block it and toggle the overview only.
function superOverviewOnlyTweak() {
    let blocked = 0;
    let ownId = 0;
    let a11y = null;
    return {
        apply() {
            blocked = GObject.signal_handler_find(global.display, {signalId: 'overlay-key'});
            if (!blocked)
                throw new Error('no overlay-key handler to replace');
            GObject.signal_handler_block(global.display, blocked);
            a11y = new Gio.Settings({schema_id: A11Y_SCHEMA});
            ownId = global.display.connect('overlay-key', () => {
                // Same rule as GNOME's handler: Super with sticky keys is a modifier.
                if (!a11y.get_boolean('stickykeys-enable'))
                    Main.overview.toggle();
            });
        },
        reset() {
            if (ownId)
                global.display.disconnect(ownId);
            if (blocked)
                GObject.signal_handler_unblock(global.display, blocked);
            ownId = blocked = 0;
            a11y = null;
        },
    };
}

// The entry's parent box is what the overview layout measures, so collapse that.
function hideSearchTweak() {
    let box = null;
    return {
        apply() {
            box = Main.overview.searchEntry?.get_parent();
            if (!box)
                return;
            box.height = 0;
            box.opacity = 0;
        },
        reset() {
            if (box) {
                box.height = -1;
                box.opacity = 255;
            }
            box = null;
        },
    };
}

function animationSpeedTweak() {
    let original = null;
    return {
        apply(speed) {
            const factor = SPEEDS[speed];
            if (!factor)
                return;
            const st = St.Settings.get();
            original = st.slow_down_factor;
            st.slow_down_factor = factor;
        },
        reset() {
            if (original !== null)
                St.Settings.get().slow_down_factor = original;
            original = null;
        },
    };
}

// GNOME only shows "… is ready" for these; this brings the window forward as well.
function focusAttentionTweak() {
    let ids = [];
    const focus = (_display, window) => {
        if (window && !window.has_focus() && !window.is_skip_taskbar())
            Main.activateWindow(window);
    };
    return {
        apply() {
            ids = ['window-demands-attention', 'window-marked-urgent']
                .map(signal => global.display.connect(signal, focus));
        },
        reset() {
            ids.forEach(id => global.display.disconnect(id));
            ids = [];
        },
    };
}

export class DesktopTweaks {
    constructor(settings) {
        this._set = new TweakSet(settings, {
            'tweak-start-on-desktop': startOnDesktopTweak(),
            'tweak-no-workspace-popup': patchTweak(WorkspaceSwitcherPopup.prototype, 'display',
                function () {
                    this.destroy();
                }),
            'tweak-no-desktop-menu': patchTweak(BackgroundMenu.prototype, 'open', () => {}),
            'tweak-super-overview-only': superOverviewOnlyTweak(),
            'tweak-hide-overview-search': hideSearchTweak(),
            'tweak-animation-speed': animationSpeedTweak(),
            'tweak-focus-attention': focusAttentionTweak(),
        });
    }

    get active() {
        return this._set.active;
    }

    destroy() {
        this._set.destroy();
    }
}
