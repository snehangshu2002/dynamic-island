import {Priority} from './activityQueue.js';

// Lets the user swap the island between its lasting activities (media, a running task, the
// dashboard) instead of always seeing the highest-priority one. Brief pop-ups (alerts, OSD,
// OTP, a finished task) still take over and then hand back to the user's pick.
export class Pager {
    constructor(queue, hasView) {
        this._queue = queue;
        this._hasView = hasView;
        this._pickId = null;
        this._seen = new Set();
    }

    // Activities the user can swap between, in priority order.
    pages() {
        return this._queue.all.filter(a => this._hasView(a) && a.priority < Priority.ALERT);
    }

    get picking() {
        return this._pickId !== null;
    }

    // What the island should show: a brief pop-up first, then the user's pick, then the
    // highest-priority activity.
    displayed() {
        const top = this._queue.all.find(a => this._hasView(a)) ?? null;
        if (!top || top.priority >= Priority.ALERT || !this._pickId)
            return top;
        return this.pages().find(a => a.id === this._pickId) ?? top;
    }

    // Moves the pick by `step` pages (wrapping). Returns false when there is nothing to swap.
    swap(step) {
        const pages = this.pages();
        if (pages.length < 2)
            return false;
        const current = this.displayed();
        const i = Math.max(0, pages.findIndex(a => a.id === current?.id));
        this._pickId = pages[(i + step + pages.length) % pages.length].id;
        this._seen = new Set(pages.map(a => a.id));
        return true;
    }

    // Selects a specific lasting page by activity id (e.g. clicking the split pill or Dashboard toggle).
    select(id) {
        const pages = this.pages();
        if (!pages.some(a => a.id === id))
            return false;
        this._pickId = id;
        this._seen = new Set(pages.map(a => a.id));
        return true;
    }

    // Called on every queue change. The pick is dropped when its activity ends, or when
    // something new arrives that the user hasn't seen yet (a new task, a player starting).
    sync() {
        if (!this._pickId)
            return;
        const pages = this.pages();
        if (!pages.some(a => a.id === this._pickId) || pages.some(a => !this._seen.has(a.id)))
            this.reset();
    }

    reset() {
        this._pickId = null;
        this._seen = new Set();
    }

    // [count, index] for page dots.
    position() {
        const pages = this.pages();
        const shown = this.displayed();
        return [pages.length, pages.findIndex(a => a.id === shown?.id)];
    }
}
