import Gio from 'gi://Gio';

import {pushAlert, removeAlertFrom} from '../core/alerts.js';

const SOURCE = 'dnd';
const SCHEMA = 'org.gnome.desktop.notifications';

// Do Not Disturb toggled. GNOME 46 keeps it as `show-banners = false` in this schema
// (ui/messageTray.js reads the same key). No UI here.
export class DndProvider {
    constructor(queue, settings) {
        this._queue = queue;
        this._settings = settings;
        this._notifications = new Gio.Settings({schema_id: SCHEMA});
        this._changedId = this._notifications.connect('changed::show-banners', () => this._onChanged());
    }

    _onChanged() {
        if (!this._settings.get_boolean('alert-dnd'))
            return;
        const dndOn = !this._notifications.get_boolean('show-banners');
        pushAlert(this._queue, SOURCE, {
            icon: dndOn ? 'notifications-disabled-symbolic' : 'preferences-system-notifications-symbolic',
            title: 'Do Not Disturb',
            detail: dndOn ? 'On' : 'Off',
            tone: dndOn ? 'warn' : 'normal',
        });
    }

    destroy() {
        this._notifications?.disconnect(this._changedId);
        this._notifications = null;
        removeAlertFrom(this._queue, SOURCE);
        this._queue = null;
        this._settings = null;
    }
}
