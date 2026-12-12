// Places a helper process's window (the AI popup, the shelf drop helper) the first time it is
// shown, then keeps it above and on every workspace. 'window-created' fires before the client
// has a size (checked against Mutter 46), so placement waits for 'shown'.
export class WindowWatcher {
    // isOurs(win) -> bool, place(win) moves the window, onForget(win) runs when it is released.
    constructor(isOurs, place, onForget = null) {
        this._isOurs = isOurs;
        this._place = place;
        this._onForget = onForget;
        this._windows = new Map(); // MetaWindow -> [shown id, unmanaged id]
    }

    watch(win) {
        if (this._windows.has(win))
            return;
        this._windows.set(win, [
            win.connect('shown', () => this._onShown(win)),
            win.connect('unmanaged', () => this.forget(win)),
        ]);
    }

    _onShown(win) {
        if (!this._isOurs(win)) {
            this.forget(win);
            return;
        }
        this._place(win);
        win.make_above();
        win.stick();
        // Only the first show needs placing; 'unmanaged' stays to drop our bookkeeping.
        const ids = this._windows.get(win);
        if (ids?.[0]) {
            win.disconnect(ids[0]);
            ids[0] = 0;
        }
    }

    forget(win) {
        this._onForget?.(win);
        const ids = this._windows.get(win);
        if (!ids)
            return;
        for (const id of ids) {
            if (id)
                win.disconnect(id);
        }
        this._windows.delete(win);
    }

    destroy() {
        for (const win of [...this._windows.keys()])
            this.forget(win);
    }
}
