import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {EffectGuard} from './effectGuard.js';
import {SignalTracker} from './signals.js';
import {pushAlert} from './alerts.js';
import {HELPER_APP_ID, ShelfProvider} from '../providers/shelf.js';
import {ShelfActions} from '../providers/shelfActions.js';

const HELPER_GAP = 10;
const NOTCH_PAD_X = 40;
const NOTCH_DROP_HEIGHT = 80;
// Helper process ids still remembered after exit, so their closing windows stay exempt.
const MAX_HELPER_PIDS = 8;

// Glue between the File Drop Shelf view and its providers, kept out of extension.js so the
// view stays pure UI and providers stay UI-free. Also places the drop helper window: a GTK4
// client can't position itself on Wayland, so the Shell moves it under the island.
//
// host: {queue, settings, path, getShelf() -> ShelfView, getIslandBottom() -> y,
//        getIslandBounds() -> {x, y, width, height, monitor}, openShelf(), closeIsland(),
//        syncGrab()}
export class ShelfBridge {
    constructor(host) {
        this._host = host;
        this._signals = new SignalTracker();
        this._dndSignals = new SignalTracker();
        this._windowSignals = new Map(); // MetaWindow -> [ids]
        this._shelfTabVisible = false;
        this._lastHelperMode = null;
        this._autoOpenedForDrag = false;
        this._addedDuringNotchDrag = false;
        this._dndActive = false;
        this._draggingOut = false;
        this._activeHelperWin = null;
        this._helperPids = [];
        this._effectGuard = new EffectGuard(win => this._isOwnWindow(win));

        this._provider = new ShelfProvider(host.path, {
            addUris: uris => this._shelf?.addUris(uris) ?? 0,
            getUris: () => this._shelf?.items ?? [],
            getOverlayLayout: () => this._getOverlayLayout(),
            onDragHover: hover => this._shelf?.setDragHover?.(hover),
            onDraggingChanged: dragging => this._onDraggingChanged(dragging),
            onUrisAdded: () => {
                this._addedDuringNotchDrag = true;
                this._shelf?.setDragHover?.(false);
                if (this._provider?.helperMode === 'notch' || !this._provider?.helperRunning)
                    this._host?.openShelf();
            },
        }, running => {
            if (running)
                this._onHelperStarted();
            const prevMode = this._lastHelperMode;
            this._lastHelperMode = running ? this._provider?.helperMode ?? null : null;
            this._host?.syncGrab?.();
            if (!running) {
                this._draggingOut = false;
                if (prevMode === 'notch') {
                    this._shelf?.setDragHover?.(false);
                    if (!this._addedDuringNotchDrag && this._autoOpenedForDrag) {
                        this._host?.setShelfOverlayPassthrough?.(false);
                        this._host?.closeIsland?.();
                    } else if (this._shelfTabVisible && (this._shelf?.count ?? 0) > 0) {
                        this._host?.setShelfOverlayPassthrough?.(true, {allReactiveOff: false});
                        this._provider?.openDropHelper({mode: 'drop'});
                    } else {
                        this._host?.setShelfOverlayPassthrough?.(false);
                    }
                    this._autoOpenedForDrag = false;
                    this._addedDuringNotchDrag = false;
                    if (!this.isDragging)
                        this._host?.onShelfDragEnded?.();
                } else if (prevMode === 'drop') {
                    this._host?.setShelfOverlayPassthrough?.(false);
                    if (!this.isDragging)
                        this._host?.onShelfDragEnded?.();
                }
            }
        });

        this._actions = new ShelfActions(host.queue);

        this._shelf?.setActions({
            onItemsChanged: () => {
                this._provider?.notifyChanged();
                this._syncOverlayForShelf();
            },
            onLayoutChanged: () => this._onLayoutChanged(),
            paste: cb => this._actions?.paste(uris => {
                if (!uris.length)
                    pushAlert(host.queue, 'shelf', {icon: 'edit-paste-symbolic', title: 'Clipboard has no files', tone: 'warn'});
                cb(uris);
            }),
            pick: () => this._provider?.pickFiles(),
            copy: uris => this._actions?.copy(uris),
            sendToPhone: uris => this._actions?.sendToPhone(uris),
        });
        this._actions.onGsconnectChanged = on => this._shelf?.setPhoneAvailable(on);

        this._syncDndListeners();
        this._signals.connect(host.settings, 'changed::enable-file-shelf', () => {
            if (!host.settings.get_boolean('enable-file-shelf'))
                this._provider?.closeDropHelper();
            this._syncDndListeners();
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

    get isDropHelperOpen() {
        return this._provider?.isDropHelperOpen() ?? false;
    }

    get isDragging() {
        return Boolean(this._draggingOut || this._dndActive || this._provider?.dragging ||
            this._provider?.helperMode === 'notch');
    }

    _syncDndListeners() {
        this._dndSignals?.destroy();
        this._dndSignals = new SignalTracker();
        if (!this._host?.settings?.get_boolean('enable-file-shelf')) {
            this._dndActive = false;
            return;
        }
        const dnd = global.backend?.get_dnd?.();
        if (!dnd)
            return;
        this._dndSignals.connect(dnd, 'dnd-enter', () => {
            this._dndActive = true;
        });
        this._dndSignals.connect(dnd, 'dnd-position-change', (_dnd, x, y) => this._onDndPositionChange(x, y));
        // On Wayland, Meta.Dnd dnd-leave can fire when the pointer enters the GTK4 helper
        // window itself, so do not kill the helper here; it closes via its own DropTarget.
        this._dndSignals.connect(dnd, 'dnd-leave', () => {
            this._dndActive = false;
            if (!this.isDragging)
                this._host?.onShelfDragEnded?.();
        });
    }

    _isInNotchDropZone(x, y) {
        const bounds = this._host?.getIslandBounds?.();
        const mon = bounds?.monitor ?? Main.layoutManager.primaryMonitor;
        if (!mon)
            return false;
        const minX = bounds ? bounds.x - NOTCH_PAD_X : Math.round(mon.x + mon.width / 2 - 160);
        const maxX = bounds ? bounds.x + bounds.width + NOTCH_PAD_X : Math.round(mon.x + mon.width / 2 + 160);
        return x >= minX && x <= maxX && y >= mon.y && y <= mon.y + NOTCH_DROP_HEIGHT;
    }

    _getOverlayLayout() {
        if (this._provider?.helperMode === 'notch')
            return this._host?.getNotchOverlayBounds?.() ?? {visible: false, x: 0, y: 0, width: 0, height: 0, rows: []};
        return this._shelf?.getOverlayLayout?.() ?? {visible: false, x: 0, y: 0, width: 0, height: 0, rows: []};
    }

    _onLayoutChanged() {
        this._provider?.notifyLayoutChanged?.();
        if (this._activeHelperWin && this._provider?.helperMode === 'drop') {
            const layout = this._getOverlayLayout();
            if (layout?.visible && layout.width > 0)
                this._activeHelperWin.move_frame(true, Math.round(layout.x), Math.round(layout.y));
        }
    }

    _syncOverlayForShelf() {
        if (!this._shelfTabVisible || !this._host?.settings?.get_boolean('enable-file-shelf'))
            return;
        if (this._provider?.helperMode === 'notch')
            return;
        if ((this._shelf?.count ?? 0) > 0) {
            this._host?.setShelfOverlayPassthrough?.(true, {allReactiveOff: false});
            if (!this._provider?.isDropHelperOpen())
                this._provider?.openDropHelper({mode: 'drop'});
            else
                this._onLayoutChanged();
        } else if (this._provider?.helperMode === 'drop') {
            this._host?.setShelfOverlayPassthrough?.(false);
            this._provider.closeDropHelper();
        }
    }

    isHelperWindow(win) {
        return this._isHelper(win);
    }

    _onDndPositionChange(x, y) {
        if (!this._host?.settings?.get_boolean('enable-file-shelf'))
            return;
        if (!this._provider || this._provider.isDropHelperOpen())
            return;
        if (!this._isInNotchDropZone(x, y))
            return;
        this._autoOpenedForDrag = !this._host?.isShelfOpen?.();
        this._addedDuringNotchDrag = false;
        this._host?.openShelfForDrag?.();
        this._shelf?.setDragHover?.(true);
        this._host?.setShelfOverlayPassthrough?.(true, {allReactiveOff: true});
        this._provider.openDropHelper({mode: 'notch'});
    }

    _onDraggingChanged(dragging) {
        this._draggingOut = Boolean(dragging);
        if (!this._draggingOut) {
            this._onLayoutChanged();
            if (!this._shelfTabVisible && this._provider?.helperMode === 'drop') {
                this._host?.setShelfOverlayPassthrough?.(false);
                this._provider.closeDropHelper();
            }
            if (!this.isDragging)
                this._host?.onShelfDragEnded?.();
        }
    }

    onShelfTabVisibilityChanged(visible) {
        const next = Boolean(visible);
        if (next === this._shelfTabVisible)
            return;
        this._shelfTabVisible = next;
        if (next) {
            if (this._provider?.helperMode === 'notch')
                return;
            this._syncOverlayForShelf();
        } else {
            if (this.isDragging || this._provider?.helperMode === 'notch')
                return;
            this._host?.setShelfOverlayPassthrough?.(false);
            if (this._provider?.helperMode === 'drop')
                this._provider.closeDropHelper();
        }
    }

    _onHelperStarted() {
        const pid = this._provider?.helperPid ?? 0;
        if (pid > 0 && !this._helperPids.includes(pid))
            this._helperPids = [...this._helperPids, pid].slice(-MAX_HELPER_PIDS);
        // Before its window maps, so no window effect gets to it first.
        this._effectGuard?.ensureFirst();
    }

    // Any helper window, running or already exiting (its close effect is decided after the
    // process is gone, so the pid has to be remembered).
    _isOwnWindow(win) {
        if (!win)
            return false;
        return win.get_gtk_application_id?.() === HELPER_APP_ID ||
            this._helperPids.includes(win.get_pid?.());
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
        this._activeHelperWin = win;
        const layout = this._getOverlayLayout();
        if (layout?.visible && layout.width > 0) {
            win.move_frame(true, Math.round(layout.x), Math.round(layout.y));
        } else {
            const mon = this._host?.getIslandBounds?.()?.monitor ?? Main.layoutManager.primaryMonitor;
            if (mon) {
                const frame = win.get_frame_rect();
                const x = Math.round(mon.x + (mon.width - frame.width) / 2);
                const panelOffset = Main.panel?.visible ? (Main.panel.height ?? 0) : 0;
                const y = this._provider?.helperMode === 'notch'
                    ? Math.round(mon.y + panelOffset)
                    : Math.round((this._host.getIslandBottom() ?? mon.y) + HELPER_GAP);
                win.move_frame(true, x, y);
            }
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
        if (this._activeHelperWin === win)
            this._activeHelperWin = null;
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
        this._dndActive = false;
        this._draggingOut = false;
        this._activeHelperWin = null;
        this._host?.setShelfOverlayPassthrough?.(false);
        for (const win of [...this._windowSignals.keys()])
            this._forgetWindow(win);
        this._dndSignals?.destroy();
        this._dndSignals = null;
        this._signals.destroy();
        this._signals = null;
        this._actions?.destroy();
        this._actions = null;
        this._provider?.destroy();
        this._provider = null;
        this._effectGuard?.destroy();
        this._effectGuard = null;
        this._host = null;
    }
}
