import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Priority} from '../core/activityQueue.js';

const ACTIVITY_ID = 'osd';
const TIMEOUT_MS = 1500;

// Two OsdWindowManager shapes are known; anything else is left alone.
// GNOME 46 ui/osdWindow.js: show(monitorIndex, icon, label, level, maxLevel) and hideAll().
//   Callers: status/volume.js (level), shellDBus.js ShowOSD (gsd-media-keys: brightness with
//   level; caps lock, airplane mode etc. without), windowManager.js (no level), switcherPopup.js.
// GNOME 51.1: showAll(icon, label, level, maxLevel) from volume.js and shellDBus.js;
//   showOne(monitorIndex, icon, label, level, maxLevel) from shellDBus.js and windowManager.js
//   (no level); show(icon, label, {monitorIndex: {level, maxLevel}}) from misc/brightnessManager.js
//   (per-monitor brightness); hideAll() from switcherPopup.js.
function osdShape(m) {
    const fn = name => typeof m?.[name] === 'function';
    if (!fn('show') || !fn('hideAll'))
        return null;
    if (m.show.length === 5 && !fn('showAll'))
        return 'gnome46';
    if (m.show.length === 3 && fn('showOne') && fn('showAll'))
        return 'gnome51';
    return null;
}

// The island sits on the primary monitor, so prefer that monitor's level.
function pickLevel(levels) {
    const primary = Main.layoutManager.primaryIndex;
    const entry = levels?.[primary] ?? Object.values(levels ?? {}).find(Boolean);
    return entry ? [entry.level, entry.maxLevel] : [undefined, undefined];
}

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
        const shape = osdShape(this._manager);
        if (!shape) {
            console.warn('dynamic-island: OsdWindowManager API not as expected; leaving GNOME OSD untouched');
            return;
        }

        this._patched = [];
        if (shape === 'gnome46') {
            this._wrap('show', (_monitorIndex, icon, label, level, maxLevel) => [icon, label, level, maxLevel]);
        } else {
            this._wrap('showAll', (icon, label, level, maxLevel) => [icon, label, level, maxLevel]);
            this._wrap('showOne', (_monitorIndex, icon, label, level, maxLevel) => [icon, label, level, maxLevel]);
            this._wrap('show', (icon, label, levels) => [icon, label, ...pickLevel(levels)]);
        }
        const provider = this;
        this._wrapRaw('hideAll', function (orig, args) {
            provider._queue?.remove(ACTIVITY_ID);
            return orig.apply(this, args);
        });
        this.active = true;
    }

    // `toOsd` maps the method's arguments to (icon, label, level, maxLevel).
    _wrap(name, toOsd) {
        const provider = this;
        this._wrapRaw(name, function (orig, args) {
            let handled = false;
            try {
                handled = provider._onShow(...toOsd(...args));
            } catch (e) {
                logError(e, 'dynamic-island: OSD intercept failed, falling back');
            }
            if (!handled || !provider._replace)
                orig.apply(this, args);
        });
    }

    _wrapRaw(name, body) {
        const orig = this._manager[name];
        this._patched.push([name, orig]);
        this._manager[name] = function (...args) {
            return body.call(this, orig, args);
        };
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
            const proto = Object.getPrototypeOf(this._manager);
            for (const [name, orig] of this._patched) {
                // Instance properties shadowed the prototype methods; removing them restores
                // the prototype lookup exactly as before.
                this._manager[name] = orig;
                if (orig === proto[name])
                    delete this._manager[name];
            }
            this._patched = null;
        }
        this.active = false;
        this._queue?.remove(ACTIVITY_ID);
        this._queue = null;
        this._manager = null;
        this._canShow = null;
    }
}
