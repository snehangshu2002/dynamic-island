import GLib from 'gi://GLib';

// One place to register everything created in enable(), so disable() can't forget anything.
export class SignalTracker {
    constructor() {
        this._signals = [];
        this._sources = [];
        this._cleanups = [];
    }

    connect(obj, signal, callback) {
        const id = obj.connect(signal, callback);
        this._signals.push([obj, id]);
        return id;
    }

    timeout(ms, callback) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            const keep = callback();
            if (!keep)
                this._sources = this._sources.filter(s => s !== id);
            return keep ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE;
        });
        this._sources.push(id);
        return id;
    }

    removeTimeout(id) {
        if (!this._sources.includes(id))
            return;
        GLib.source_remove(id);
        this._sources = this._sources.filter(s => s !== id);
    }

    // For monkey-patches, D-Bus exports, proxies: anything with a custom undo.
    addCleanup(fn) {
        this._cleanups.push(fn);
    }

    destroy() {
        for (const [obj, id] of this._signals) {
            try {
                obj.disconnect(id);
            } catch (e) {
                // Object may already be finalized during shell teardown.
            }
        }
        this._signals = [];
        this._sources.forEach(id => GLib.source_remove(id));
        this._sources = [];
        // Undo in reverse order so later patches unwind before the ones they wrap.
        this._cleanups.reverse().forEach(fn => fn());
        this._cleanups = [];
    }
}
