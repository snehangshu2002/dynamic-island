import St from 'gi://St';
import Clutter from 'gi://Clutter';

import {SignalTracker} from '../../../core/signals.js';

// The row (with its divider) holding the top bar's tray indicators. It is hidden while empty so
// a quiet top bar doesn't waste space; the integration step reparents indicators in and out of
// `box`, and the row appears with the first one. Counts only shown indicators: an owner may
// hide its icon (Search Light's panel icon switch) while it sits here, and an all-hidden row
// would still take up space.
export class TrayRow {
    constructor() {
        this._signals = new SignalTracker();
        this._visIds = new Map();
        this.box = new St.BoxLayout({style_class: 'di-dash-tray', x_expand: true, x_align: Clutter.ActorAlign.CENTER});
        this.row = new St.BoxLayout({style_class: 'di-dash-tray-row', x_expand: true, visible: false});
        this.row.add_child(this.box);
        const sync = () => (this.row.visible = this.box.get_children().some(c => c.visible));
        this._signals.connect(this.box, 'child-added', (_b, child) => {
            if (!this._visIds.has(child))
                this._visIds.set(child, child.connect('notify::visible', sync));
            sync();
        });
        this._signals.connect(this.box, 'child-removed', (_b, child) => {
            const id = this._visIds.get(child);
            if (id)
                child.disconnect(id);
            this._visIds.delete(child);
            sync();
        });
    }

    destroy() {
        // Indicators belong to other extensions and outlive this view.
        for (const [child, id] of this._visIds) {
            try {
                child.disconnect(id);
            } catch {
                // Already finalized along with its owner.
            }
        }
        this._visIds.clear();
        this._signals.destroy();
    }
}
