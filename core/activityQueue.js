import GObject from 'gi://GObject';
import GLib from 'gi://GLib';

// Higher number wins. Matches the order in CLAUDE.md.
export const Priority = Object.freeze({
    IDLE: 0,
    MEDIA: 10,
    TIMER: 15,
    TASK_RUNNING: 20,
    ALERT: 25,
    NOTIFICATION: 28,
    OSD: 30,
    TASK_FINISHED: 40,
    VOICE: 45, // the user asked for it
    OTP: 50,
});

// Providers push activities here; the island listens to 'changed' and renders `current`.
export const ActivityQueue = GObject.registerClass({
    Signals: {'changed': {}},
}, class ActivityQueue extends GObject.Object {
    _init() {
        super._init();
        this._activities = new Map();
        this._timeouts = new Map();
    }

    get current() {
        let best = null;
        for (const a of this._activities.values()) {
            if (!best || a.priority > best.priority)
                best = a;
        }
        return best;
    }

    get all() {
        return [...this._activities.values()].sort((a, b) => b.priority - a.priority);
    }

    get(id) {
        return this._activities.get(id);
    }

    // activity: { id, source, priority, view, data, timeoutMs, sticky }
    push(activity) {
        this._clearTimeout(activity.id);
        this._activities.set(activity.id, activity);

        if (!activity.sticky && activity.timeoutMs > 0) {
            const tid = GLib.timeout_add(GLib.PRIORITY_DEFAULT, activity.timeoutMs, () => {
                this._timeouts.delete(activity.id);
                this.remove(activity.id);
                return GLib.SOURCE_REMOVE;
            });
            this._timeouts.set(activity.id, tid);
        }
        this.emit('changed');
    }

    remove(id) {
        this._clearTimeout(id);
        if (this._activities.delete(id))
            this.emit('changed');
    }

    _clearTimeout(id) {
        const tid = this._timeouts.get(id);
        if (tid) {
            GLib.source_remove(tid);
            this._timeouts.delete(id);
        }
    }

    destroy() {
        for (const tid of this._timeouts.values())
            GLib.source_remove(tid);
        this._timeouts.clear();
        this._activities.clear();
    }
});
