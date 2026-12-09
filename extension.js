import Clutter from 'gi://Clutter';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {SignalTracker} from './core/signals.js';
import {ActivityQueue, Priority} from './core/activityQueue.js';
import {Island} from './ui/island.js';
import {MediaView} from './ui/views/mediaView.js';
import {OsdView} from './ui/views/osdView.js';
import {TaskView} from './ui/views/taskView.js';
import {OtpView} from './ui/views/otpView.js';
import {MprisProvider} from './providers/mpris.js';
import {OsdProvider} from './providers/osd.js';
import {TasksProvider} from './providers/tasks.js';
import {OtpProvider} from './providers/otp.js';

export default class DynamicIslandExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._signals = new SignalTracker();
        this._queue = new ActivityQueue();
        this._island = new Island(this._settings);
        this._activeView = null;
        this._userExpanded = false;

        // Views reach providers only through these callbacks, so they stay free of D-Bus.
        this._views = {
            media: new MediaView({
                playPause: bus => this._mpris?.playPause(bus),
                next: bus => this._mpris?.next(bus),
                previous: bus => this._mpris?.previous(bus),
                getPosition: (bus, cb) => this._mpris?.getPosition(bus, cb),
                nextPlayer: () => this._mpris?.nextPlayer(),
            }),
            osd: new OsdView(),
            task: new TaskView(),
            otp: new OtpView({
                dismiss: () => this._otp?.dismiss(),
                clearAfterSec: () => this._settings?.get_int('otp-clipboard-clear-sec') ?? 0,
            }),
        };

        this._signals.connect(this._island, 'button-press-event', () => this._onIslandClicked());
        this._signals.connect(this._queue, 'changed', () => this._onQueueChanged());

        this._mpris = new MprisProvider(this._queue);
        this._osd = new OsdProvider(this._queue, {
            replace: true,
            // Hand the OSD back to GNOME when the island is hidden (fullscreen) or busy with
            // something more important, so volume/brightness feedback is never lost.
            canShow: () => (this._island?.visible ?? false) &&
                (this._displayed()?.priority ?? 0) <= Priority.OSD,
        });
        this._tasks = new TasksProvider(this._queue, this._settings);
        this._otp = new OtpProvider(this._queue);
    }

    // Highest-priority activity that has a view; others wait their turn instead of blanking the island.
    _displayed() {
        return this._queue?.all.find(a => this._views?.[a.view]) ?? null;
    }

    _onQueueChanged() {
        const activity = this._displayed();
        const view = activity ? this._views[activity.view] : null;

        if (view !== this._activeView) {
            this._activeView?.setExpanded(false);
            this._activeView?.setActive?.(false);
            this._activeView = view;
            this._userExpanded = false;
        }
        view?.update(activity.data);
        view?.setActive?.(true);
        this._applyState();
    }

    _onIslandClicked() {
        // Buttons inside a view stop the event, so this only fires on the island's background.
        const view = this._activeView;
        if (!view || view.autoExpand)
            return Clutter.EVENT_PROPAGATE;
        this._userExpanded = !this._userExpanded;
        this._applyState();
        return Clutter.EVENT_STOP;
    }

    _applyState() {
        const view = this._activeView;
        if (!view) {
            this._island.setContent(null);
            this._island.collapse();
            return;
        }
        const expanded = view.autoExpand || this._userExpanded;
        view.setExpanded(expanded);
        this._island.setContent(expanded ? view.actor : view.compactActor);
        if (expanded)
            this._island.expand(view.expandedSize);
        else
            this._island.collapse(view.compactSize);
    }

    disable() {
        // Providers first: they remove their activities from the queue on the way out.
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
        this._island?.setContent(null);
        for (const view of Object.values(this._views ?? {}))
            view.destroy();
        this._views = null;
        this._activeView = null;
        this._queue?.destroy();
        this._queue = null;
        this._island?.destroy();
        this._island = null;
        this._settings = null;
    }
}
