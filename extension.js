import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {SignalTracker} from './core/signals.js';
import {ActivityQueue} from './core/activityQueue.js';
import {Island} from './ui/island.js';
import {MprisProvider} from './providers/mpris.js';

export default class DynamicIslandExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._signals = new SignalTracker();
        this._queue = new ActivityQueue();
        this._island = new Island(this._settings);

        // Temporary until views exist: click toggles so the animation can be tested by hand.
        this._signals.connect(this._island, 'button-press-event', () => {
            if (this._island.expanded)
                this._island.collapse();
            else
                this._island.expand();
        });

        this._signals.connect(this._queue, 'changed', () => this._onQueueChanged());

        this._mpris = new MprisProvider(this._queue);
    }

    _onQueueChanged() {
        // Views get wired in as each MVP step lands.
        if (this._queue.current)
            this._island.expand();
        else
            this._island.collapse();
    }

    disable() {
        // Providers first: they remove their activities from the queue on the way out.
        this._mpris?.destroy();
        this._mpris = null;
        this._signals?.destroy();
        this._signals = null;
        this._queue?.destroy();
        this._queue = null;
        this._island?.destroy();
        this._island = null;
        this._settings = null;
    }
}
