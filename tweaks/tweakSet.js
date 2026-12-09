// Runs a group of shell tweaks, each bound to one GSettings key. A tweak is
// {apply(value), reset()}; it is applied while its key is not at the "GNOME default"
// value (false, or 'default' for string keys) and reset when the key goes back, when it
// fails, or on destroy(). Keys change live from prefs, so every tweak must be undoable.
export class TweakSet {
    constructor(settings, tweaks) {
        this._settings = settings;
        this._tweaks = tweaks;
        this._active = new Set();
        this._ids = Object.keys(tweaks).map(key =>
            settings.connect(`changed::${key}`, () => this._sync(key)));
        Object.keys(tweaks).forEach(key => this._sync(key));
    }

    get active() {
        return [...this._active];
    }

    _sync(key) {
        const value = this._settings.get_value(key).recursiveUnpack();
        const tweak = this._tweaks[key];
        this._reset(key);
        if (value === false || value === 'default')
            return;
        try {
            tweak.apply(value);
            this._active.add(key);
        } catch (e) {
            // GNOME internals move between releases; a broken tweak must not take the
            // extension down with it.
            logError(e, `dynamic-island: tweak ${key} failed`);
            this._reset(key, true);
        }
    }

    _reset(key, force = false) {
        if (!force && !this._active.has(key))
            return;
        this._active.delete(key);
        try {
            this._tweaks[key].reset();
        } catch (e) {
            logError(e, `dynamic-island: undoing tweak ${key} failed`);
        }
    }

    destroy() {
        this._ids.forEach(id => this._settings.disconnect(id));
        this._ids = [];
        // Undo in reverse so tweaks that build on earlier ones unwind first.
        Object.keys(this._tweaks).reverse().forEach(key => this._reset(key));
        this._settings = null;
    }
}
