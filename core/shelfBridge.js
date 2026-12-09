import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SignalTracker} from './signals.js';
import {pushAlert} from './alerts.js';
import {HELPER_APP_ID, ShelfProvider} from '../providers/shelf.js';
import {ShelfActions} from '../providers/shelfActions.js';

const HELPER_GAP = 10;

// Glue between the File Drop Shelf view and its providers, kept out of extension.js so the
// view stays pure UI and providers stay UI-free. Also places the drop helper window: a GTK4
// client can't position itself on Wayland, so the Shell moves it under the island.
//
// host: {queue, settings, path, getShelf() -> ShelfView, getIslandBottom() -> y,
//        openShelf(), closeIsland()}
export class ShelfBridge {
    constructor(host) {
        this._host = host;
        this._signals = new SignalTracker();
        this._windowSignals = new Map(); // MetaWindow -> [ids]

        this._provider = new ShelfProvider(host.path, {
            addUris: uris => {
                const added = this._shelf?.addUris(uris) ?? 0;
                // A drop from the helper should be visible straight away, unless that would
                // steal the pointer grab from the helper's own drag (it closes the island).
                if (added > 0 && !this._provider?.helperRunning)
                    host.openShelf();
                return added;
            },
            getUris: () => this._shelf?.items ?? [],
        }, running => this._shelf?.setDropModeActive(running));

        this._actions = new ShelfActions(host.queue);

        this._shelf?.setActions({
            onItemsChanged: () => this._provider?.notifyChanged(),
            paste: cb => this._actions?.paste(uris => {
                if (!uris.length)
                    pushAlert(host.queue, 'shelf', {icon: 'edit-paste-symbolic', title: 'Clipboard has no files', tone: 'warn'});
                cb(uris);
            }),
            pick: () => this._provider?.pickFiles(),
            toggleDropMode: () => this._toggleDropMode(),
            copy: uris => this._actions?.copy(uris),
            sendToPhone: uris => this._actions?.sendToPhone(uris),
        });
        this._actions.onGsconnectChanged = on => this._shelf?.setPhoneAvailable(on);

        this._signals.connect(host.settings, 'changed::enable-file-shelf', () => {
            if (!host.settings.get_boolean('enable-file-shelf'))
                this._provider?.stopHelper();
        });
        // Checked against GNOME Shell / Mutter 46: window-created fires before the client has
        // a size, so placement waits for the window's first 'shown'.
        this._signals.connect(global.display, 'window-created', (_d, win) => this._onWindowCreated(win));
    }

    get _shelf() {
        return this._host?.getShelf();
    }

    get provider() {
        return this._provider;
    }

    _toggleDropMode() {
        if (!this._provider)
            return;
        const starting = !this._provider.helperRunning;
        // The island's modal grab would swallow drags meant for the helper window.
        if (starting)
            this._host.closeIsland();
        this._provider.toggleHelper();
    }

    _isHelper(win) {
        if (!this._provider?.helperRunning)
            return false;
        return win.get_gtk_application_id?.() === HELPER_APP_ID ||
            (this._provider.helperPid > 0 && win.get_pid() === this._provider.helperPid);
    }

    _onWindowCreated(win) {
        if (this._windowSignals.has(win))
            return;
        const ids = [
            win.connect('shown', () => this._placeHelper(win)),
            win.connect('unmanaged', () => this._forgetWindow(win)),
        ];
        this._windowSignals.set(win, ids);
    }

    _placeHelper(win) {
        if (!this._isHelper(win)) {
            this._forgetWindow(win);
            return;
        }
        const mon = Main.layoutManager.primaryMonitor;
        if (mon) {
            const frame = win.get_frame_rect();
            const x = Math.round(mon.x + (mon.width - frame.width) / 2);
            const y = Math.round((this._host.getIslandBottom() ?? mon.y) + HELPER_GAP);
            win.move_frame(true, x, y);
        }
        win.make_above();
        win.stick();
        // Only the first show needs placing; keep 'unmanaged' to drop our bookkeeping.
        const ids = this._windowSignals.get(win);
        if (ids?.[0]) {
            win.disconnect(ids[0]);
            ids[0] = 0;
        }
    }

    _forgetWindow(win) {
        const ids = this._windowSignals.get(win);
        if (!ids)
            return;
        for (const id of ids) {
            if (id)
                win.disconnect(id);
        }
        this._windowSignals.delete(win);
    }

    destroy() {
        for (const win of [...this._windowSignals.keys()])
            this._forgetWindow(win);
        this._signals.destroy();
        this._signals = null;
        this._actions?.destroy();
        this._actions = null;
        this._provider?.destroy();
        this._provider = null;
        this._host = null;
    }
}
