import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {SignalTracker} from './core/signals.js';
import {ActivityQueue, Priority} from './core/activityQueue.js';
import {Pager} from './core/pager.js';
import {Island} from './ui/island.js';
import {MediaView} from './ui/views/mediaView.js';
import {OsdView} from './ui/views/osdView.js';
import {TaskView} from './ui/views/taskView.js';
import {OtpView} from './ui/views/otpView.js';
import {AlertView} from './ui/views/alertView.js';
import {DashboardView} from './ui/views/dashboard/dashboardView.js';
import {MprisProvider} from './providers/mpris.js';
import {OsdProvider} from './providers/osd.js';
import {TasksProvider} from './providers/tasks.js';
import {OtpProvider} from './providers/otp.js';
import {LockKeysProvider} from './providers/lockKeys.js';
import {DndProvider} from './providers/dnd.js';
import {PowerProvider} from './providers/power.js';
import {RemovableProvider} from './providers/removable.js';
import {TopBarTweaks} from './tweaks/topBar.js';
import {DesktopTweaks} from './tweaks/desktop.js';
import {TrayTweaks} from './tweaks/tray.js';
import {DashboardProvider} from './providers/dashboard.js';

// Pointer leaving the island briefly (e.g. while it reshapes) shouldn't snap it shut.
const HOVER_LEAVE_MS = 250;
// One swap per scroll gesture: a touchpad sends a stream of small scroll events.
const SWAP_COOLDOWN_MS = 400;

export default class DynamicIslandExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._signals = new SignalTracker();
        this._queue = new ActivityQueue();
        this._pager = new Pager(this._queue, a => Boolean(this._views?.[a.view]));
        this._swapping = false;
        this._lastSwap = 0;
        this._scrollAcc = 0;
        this._island = new Island(this._settings);
        this._activeView = null;
        this._secondaryView = null;
        this._userExpanded = false;
        this._hoverExpanded = false;
        this._hoverLeaveId = 0;
        this._pinned = false;
        this._grab = null;

        // Views reach providers only through these callbacks, so they stay free of D-Bus.
        this._views = {
            media: new MediaView({
                playPause: bus => this._mpris?.playPause(bus),
                next: bus => this._mpris?.next(bus),
                previous: bus => this._mpris?.previous(bus),
                getPosition: (bus, cb) => this._mpris?.getPosition(bus, cb),
                nextPlayer: () => this._mpris?.nextPlayer(),
                // The view's autoExpand can change on its own (track-change peek).
                relayout: () => {
                    if (this._island)
                        this._applyState();
                },
            }),
            osd: new OsdView(),
            alert: new AlertView(),
            dashboard: new DashboardView({
                setDetail: on => this._dashboard?.actions.setDetail(on),
                activate: id => this._dashboard?.actions.activate(id),
                dismiss: id => this._dashboard?.actions.dismiss(id),
                clearAll: () => this._dashboard?.actions.clearAll(),
                setDnd: on => this._dashboard?.actions.setDnd(on),
            }),
            task: new TaskView(),
            otp: new OtpView({
                dismiss: () => this._otp?.dismiss(),
                clearAfterSec: () => this._settings?.get_int('otp-clipboard-clear-sec') ?? 0,
            }),
        };

        this._signals.connect(this._island, 'button-press-event', (_a, event) => this._onIslandClicked(event));
        this._signals.connect(this._island, 'notify::hover', () => this._onHoverChanged());
        this._signals.connect(this._island, 'scroll-event', (_a, event) => this._onScroll(event));
        this._signals.connect(this._queue, 'changed', () => this._onQueueChanged());
        this._signals.connect(this._island, 'captured-event', (_a, event) => this._onGrabbedEvent(event));
        for (const key of ['expand-on-hover', 'auto-hide-idle'])
            this._signals.connect(this._settings, `changed::${key}`, () => this._onHoverChanged());

        this._mpris = new MprisProvider(this._queue);
        this._osd = new OsdProvider(this._queue, {
            replace: true,
            // Hand the OSD back to GNOME when the island can't be seen (fullscreen, screenshot UI)
            // or is busy with something more important, so volume/brightness feedback is never lost.
            canShow: () => (this._island?.canBeSeen ?? false) &&
                (this._displayed()?.priority ?? 0) <= Priority.OSD,
        });
        this._tasks = new TasksProvider(this._queue, this._settings);
        this._otp = new OtpProvider(this._queue);
        this._dashboard = new DashboardProvider(this._queue);
        this._tweaks = [
            new TopBarTweaks(this._settings),
            new DesktopTweaks(this._settings),
            // Must be undone before the dashboard view is destroyed, or other extensions'
            // indicators would be destroyed with its tray row.
            new TrayTweaks(this._settings, () => this._views?.dashboard?.trayBox),
        ];
        this._alertProviders = [
            new LockKeysProvider(this._queue, this._settings),
            new DndProvider(this._queue, this._settings),
            new PowerProvider(this._queue, this._settings),
            new RemovableProvider(this._queue, this._settings),
        ];
        this._applyState();
    }

    // Highest-priority activity that has a view; others wait their turn instead of blanking the island.
    _displayed() {
        return this._pager?.displayed() ?? null;
    }

    // Next activity whose view differs from the main one and has a compact form, for the split pill.
    _secondary(primary) {
        if (!primary)
            return null;
        // The idle dashboard is what the island shows when nothing else is going on, so it
        // never gets a pill of its own beside another activity: two pills read as two islands.
        // Neither do pages the user swapped away from; the dots show they're still there.
        const swappedAway = this._pager.picking ? new Set(this._pager.pages().map(a => a.id)) : null;
        return this._queue.all.find(a =>
            a.view !== primary.view && this._views[a.view]?.compactActor &&
            a.priority !== Priority.IDLE && !swappedAway?.has(a.id)) ?? null;
    }

    _onQueueChanged() {
        this._pager.sync();
        const primary = this._displayed();
        const secondary = this._secondary(primary);
        const view = primary ? this._views[primary.view] : null;
        const secView = secondary ? this._views[secondary.view] : null;

        if (view !== this._activeView) {
            const old = this._activeView;
            old?.setExpanded(false);
            if (old !== secView)
                old?.setActive?.(false);
            this._activeView = view;
            // Swapping pages keeps the island open; anything else starts collapsed.
            if (!this._swapping)
                this._userExpanded = false;
            if (view) {
                this._island.nudge();
            } else {
                // An idle island stops tracking hover, so no 'leave' will arrive to reset it.
                this._setPinned(false);
                this._hoverExpanded = false;
            }
        }
        if (secView !== this._secondaryView) {
            if (this._secondaryView && this._secondaryView !== view)
                this._secondaryView.setActive?.(false);
            this._secondaryView = secView;
        }

        view?.update(primary.data);
        view?.setActive?.(true);
        if (secView) {
            secView.update(secondary.data);
            secView.setExpanded(false);
            secView.setActive?.(true);
        }
        this._applyState();
    }

    _onIslandClicked(event) {
        // Right-click pins the current view open; it unpins when the island goes idle.
        if (event?.get_button() === Clutter.BUTTON_SECONDARY) {
            if (!this._activeView)
                return Clutter.EVENT_PROPAGATE;
            this._setPinned(!this._pinned);
            this._applyState();
            return Clutter.EVENT_STOP;
        }
        // Buttons inside a view stop the event, so this only fires on the island's background.
        const view = this._activeView;
        if (!view || view.autoExpand)
            return Clutter.EVENT_PROPAGATE;
        // A dashboard is used, not glanced at: clicking its graphs or calendar must not close
        // it. It closes from outside instead (_onGrabbedEvent).
        if (view.stayOpenOnClick && this._userExpanded)
            return Clutter.EVENT_STOP;
        if (this._userExpanded)
            this._close();
        else {
            this._userExpanded = true;
            this._applyState();
        }
        return Clutter.EVENT_STOP;
    }

    // Closing also ends any swap, so the island settles back on its most important activity.
    _close() {
        this._userExpanded = false;
        if (this._pager.picking) {
            this._pager.reset();
            this._onQueueChanged();
        } else {
            this._applyState();
        }
    }

    // While the user has the island open it holds a modal grab, like GNOME's own popup menus
    // (GNOME 46 popupMenu.js). Without it a click on an already-focused app window goes
    // straight to the client and the island never hears about it. The outside click is
    // eaten, as with any shell popup; Escape closes too.
    _syncGrab() {
        const want = this._userExpanded && !this._pinned && Boolean(this._activeView);
        if (want && !this._grab) {
            this._grab = Main.pushModal(this._island, {actionMode: Shell.ActionMode.POPUP});
        } else if (!want && this._grab) {
            const grab = this._grab;
            this._grab = null;
            Main.popModal(grab);
        }
    }

    // Scroll (wheel or touchpad) on the island swaps between media, a running task and the
    // dashboard, like paging. Scroll areas inside a view (e.g. notifications) keep the event.
    _onScroll(event) {
        let step = 0;
        switch (event.get_scroll_direction()) {
        case Clutter.ScrollDirection.UP:
        case Clutter.ScrollDirection.LEFT:
            step = -1;
            break;
        case Clutter.ScrollDirection.DOWN:
        case Clutter.ScrollDirection.RIGHT:
            step = 1;
            break;
        case Clutter.ScrollDirection.SMOOTH: {
            const [dx, dy] = event.get_scroll_delta();
            this._scrollAcc += Math.abs(dx) > Math.abs(dy) ? dx : dy;
            if (Math.abs(this._scrollAcc) < 1)
                return Clutter.EVENT_STOP;
            step = Math.sign(this._scrollAcc);
            this._scrollAcc = 0;
            break;
        }
        }
        if (step)
            this._swap(step);
        return Clutter.EVENT_STOP;
    }

    _swap(step) {
        const now = GLib.get_monotonic_time() / 1000;
        if (now - this._lastSwap < SWAP_COOLDOWN_MS)
            return;
        if (!this._pager.swap(step))
            return;
        this._lastSwap = now;
        this._swapping = true;
        try {
            this._onQueueChanged();
        } finally {
            this._swapping = false;
        }
    }

    _onGrabbedEvent(event) {
        if (!this._grab)
            return Clutter.EVENT_PROPAGATE;
        const type = event.type();
        if (type === Clutter.EventType.KEY_PRESS) {
            const key = event.get_key_symbol();
            if (key === Clutter.KEY_Left || key === Clutter.KEY_Right) {
                this._swap(key === Clutter.KEY_Left ? -1 : 1);
                return Clutter.EVENT_STOP;
            }
        }
        if (type === Clutter.EventType.SCROLL) {
            // Under the grab, scrolls outside the island arrive here too; only the island's own count.
            const target = global.stage.get_event_actor(event);
            if (!this._island.contains(target))
                return Clutter.EVENT_STOP;
        }
        const escape = type === Clutter.EventType.KEY_PRESS &&
            event.get_key_symbol() === Clutter.KEY_Escape;
        const press = type === Clutter.EventType.BUTTON_PRESS ||
            type === Clutter.EventType.TOUCH_BEGIN;
        if (!escape && !press)
            return Clutter.EVENT_PROPAGATE;
        if (press) {
            const target = global.stage.get_event_actor(event);
            const island = this._island;
            if (island.contains(target) || island.secondaryActor?.contains(target))
                return Clutter.EVENT_PROPAGATE;
        }
        this._close();
        // Stop it: under the grab an outside press is delivered to the island itself, and
        // letting it bubble would reopen it through _onIslandClicked.
        return Clutter.EVENT_STOP;
    }

    _setPinned(pinned) {
        this._pinned = pinned;
        this._island.setPinned(pinned);
    }

    _onHoverChanged() {
        const want = this._settings.get_boolean('expand-on-hover') && this._island.hover;
        if (this._hoverLeaveId) {
            this._signals.removeTimeout(this._hoverLeaveId);
            this._hoverLeaveId = 0;
        }
        if (!want && this._hoverExpanded) {
            this._hoverLeaveId = this._signals.timeout(HOVER_LEAVE_MS, () => {
                this._hoverLeaveId = 0;
                this._hoverExpanded = false;
                this._applyState();
                return false;
            });
            return;
        }
        this._hoverExpanded = want;
        this._applyState();
    }

    _applyState() {
        const island = this._island;
        const view = this._activeView;
        const sec = this._secondaryView;

        island.setInteractive(Boolean(view));
        island.setHidden('idle', !view && this._settings.get_boolean('auto-hide-idle'));

        const expanded = Boolean(view) &&
            (view.autoExpand || this._userExpanded || this._hoverExpanded || this._pinned);
        view?.setExpanded(expanded);
        const mainActor = view ? (expanded ? view.actor : view.compactActor) : null;
        const secActor = sec?.compactActor ?? null;

        // An actor has one parent: free it from the other pill before placing it.
        if (secActor && island.content === secActor)
            island.setContent(null);
        if (mainActor && island.secondaryContent === mainActor)
            island.setSecondary(null);

        island.setSecondary(secActor, secActor ? sec.compactSize : null);
        island.setContent(mainActor);
        island.setGlow(view?.glow ?? null);
        const [count, index] = this._pager.position();
        island.setPages(count, index, expanded);
        if (!view)
            island.collapse();
        else if (expanded)
            island.expand(view.expandedSize);
        else
            island.collapse(view.compactSize);
        this._syncGrab();
    }

    disable() {
        // Providers first: they remove their activities from the queue on the way out.
        this._dashboard?.destroy();
        this._dashboard = null;
        this._alertProviders?.forEach(p => p.destroy());
        this._alertProviders = null;
        this._tweaks?.forEach(t => t.destroy());
        this._tweaks = null;
        this._otp?.destroy();
        this._otp = null;
        this._tasks?.destroy();
        this._tasks = null;
        this._osd?.destroy();
        this._osd = null;
        this._mpris?.destroy();
        this._mpris = null;
        this._signals?.destroy();
        this._signals = null;
        this._hoverLeaveId = 0;
        this._userExpanded = false;
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._island?.setContent(null);
        this._island?.setSecondary(null);
        for (const view of Object.values(this._views ?? {}))
            view.destroy();
        this._views = null;
        this._activeView = null;
        this._secondaryView = null;
        this._pager = null;
        this._queue?.destroy();
        this._queue = null;
        this._island?.destroy();
        this._island = null;
        this._settings = null;
    }
}
