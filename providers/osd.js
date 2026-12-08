import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Priority} from '../core/activityQueue.js';

const ACTIVITY_ID = 'osd';
const TIMEOUT_MS = 1500;

// Checked against GNOME Shell 46 ui/osdWindow.js: OsdWindowManager.show(monitorIndex, icon,
// label, level, maxLevel) and hideAll(). Callers: status/volume.js (volume, with level),
// shellDBus.js ShowOSD (gsd-media-keys: brightness with level; caps lock, airplane mode etc.
// without), windowManager.js (no level), switcherPopup.js (hideAll).
const EXPECTED_SHOW_ARGS = 5;

function kindFromIcon(icon) {
    const name = icon?.to_string?.() ?? '';
    if (name.includes('brightness'))
        return name.includes('keyboard') ? 'keyboard-brightness' : 'brightness';
    if (name.includes('microphone'))
        return 'microphone';
    if (name.includes('volume') || name.includes('audio'))
        return 'volume';
    return 'other';
}

// Intercepts level OSDs (volume, brightness) and turns them into island activities.
// No UI here. With `replace: false` it only observes and GNOME's OSD still shows.
// `canShow()` lets the caller hand an OSD back to GNOME when the island can't be seen
// (it is hidden over fullscreen windows, where GNOME's OSD still appears).
export class OsdProvider {
    constructor(queue, {replace, canShow = () => true}) {
        this._queue = queue;
        this._replace = replace;
        this._canShow = canShow;
        this._manager = Main.osdWindowManager;
        this.active = false;

        // Safeguard: if GNOME changed this API, leave it alone and GNOME's OSD keeps working.
        const show = this._manager?.show;
        const hideAll = this._manager?.hideAll;
        if (typeof show !== 'function' || typeof hideAll !== 'function' ||
            show.length !== EXPECTED_SHOW_ARGS) {
            console.warn('dynamic-island: OsdWindowManager API not as expected; leaving GNOME OSD untouched');
            return;
        }

        this._origShow = show;
        this._origHideAll = hideAll;
        const provider = this;
        this._manager.show = function (monitorIndex, icon, label, level, maxLevel) {
            let handled = false;
            try {
                handled = provider._onShow(icon, label, level, maxLevel);
            } catch (e) {
                logError(e, 'dynamic-island: OSD intercept failed, falling back');
            }
            if (!handled || !provider._replace)
                provider._origShow.call(this, monitorIndex, icon, label, level, maxLevel);
        };
        this._manager.hideAll = function () {
            provider._queue?.remove(ACTIVITY_ID);
            provider._origHideAll.call(this);
        };
        this.active = true;
    }

    // Returns true when the island takes this OSD; false sends it to GNOME's own.
    _onShow(icon, label, level, maxLevel) {
        if (typeof level !== 'number' || !Number.isFinite(level) || !this._canShow())
            return false;
        const max = typeof maxLevel === 'number' && maxLevel > 0 ? maxLevel : 1;
        this._queue.push({
            id: ACTIVITY_ID,
            source: 'osd',
            priority: Priority.OSD,
            view: 'osd',
            data: {
                kind: kindFromIcon(icon),
                icon,
                label: label ?? '',
                // GNOME allows overamplified volume (maxLevel 1.5); keep both so the view can mark it.
                level: Math.max(0, level),
                maxLevel: max,
            },
            timeoutMs: TIMEOUT_MS,
            sticky: false,
        });
        return true;
    }

    destroy() {
        if (this.active) {
            this._manager.show = this._origShow;
            this._manager.hideAll = this._origHideAll;
            // Instance properties shadowed the prototype methods; removing them restores the
            // prototype lookup exactly as before.
            if (this._manager.show === Object.getPrototypeOf(this._manager).show)
                delete this._manager.show;
            if (this._manager.hideAll === Object.getPrototypeOf(this._manager).hideAll)
                delete this._manager.hideAll;
        }
        this.active = false;
        this._queue?.remove(ACTIVITY_ID);
        this._queue = null;
        this._manager = null;
        this._canShow = null;
    }
}
