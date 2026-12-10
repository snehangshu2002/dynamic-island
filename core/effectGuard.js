import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Keeps window open/close effects off windows the extension owns.
//
// The Shelf's invisible helper windows open and close right over the island. Window-effect
// extensions animate every normal window there: Burn My Windows' TV Glitch drew broken
// letters across the island. They hook Main.wm._shouldAnimateActor, and Burn My Windows picks
// its effect before GNOME's own skipNextEffect() check, so that check can't stop it. Our check
// therefore has to run first: ensureFirst() is called right before a helper window maps.
// Checked against GNOME Shell 46 (windowManager.js) and Burn My Windows 46.
export class EffectGuard {
    // isExempt(metaWindow) -> true for windows that must never be animated.
    constructor(isExempt) {
        this._isExempt = isExempt;
        this._wrappers = [];
    }

    ensureFirst() {
        const wm = Main.wm;
        if (typeof wm?._shouldAnimateActor !== 'function')
            return;
        const top = this._wrappers[this._wrappers.length - 1];
        if (top && wm._shouldAnimateActor === top.fn)
            return;
        const entry = {prev: wm._shouldAnimateActor, active: true, fn: null};
        const isExempt = this._isExempt;
        entry.fn = function (actor, types) {
            if (entry.active && isExempt(actor?.meta_window)) {
                this._skippedActors?.delete(actor);
                return false;
            }
            return entry.prev.call(this, actor, types);
        };
        wm._shouldAnimateActor = entry.fn;
        this._wrappers.push(entry);
    }

    destroy() {
        // Unwind from the top. A wrapper another extension has since wrapped can't be taken
        // out without breaking its chain, so it stays and just passes everything through.
        for (let k = this._wrappers.length - 1; k >= 0; k--) {
            const entry = this._wrappers[k];
            entry.active = false;
            if (Main.wm?._shouldAnimateActor === entry.fn)
                Main.wm._shouldAnimateActor = entry.prev;
        }
        this._wrappers = [];
        this._isExempt = () => false;
    }
}
