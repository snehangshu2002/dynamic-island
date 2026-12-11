import Clutter from 'gi://Clutter';

import {pushAlert, removeAlertFrom} from '../core/alerts.js';

const SOURCE = 'lock-keys';

// Caps Lock / Num Lock changes. Same keymap API GNOME Shell 46 uses for its own
// "Caps lock is on" hint (ui/shellEntry.js). No UI here.
export class LockKeysProvider {
    constructor(queue, settings) {
        this._queue = queue;
        this._settings = settings;
        // Clutter.get_default_backend() is gone in GNOME 51 (checked 51.1); the stage's context has it.
        const backend = Clutter.get_default_backend?.() ?? global.stage.context.get_backend();
        this._keymap = backend.get_default_seat().get_keymap();
        this._caps = this._keymap.get_caps_lock_state();
        this._num = this._keymap.get_num_lock_state();
        this._changedId = this._keymap.connect('state-changed', () => this._onStateChanged());
    }

    // state-changed also fires for other modifier changes, so compare with what we last saw.
    _onStateChanged() {
        const caps = this._keymap.get_caps_lock_state();
        const num = this._keymap.get_num_lock_state();
        const capsChanged = caps !== this._caps;
        const numChanged = num !== this._num;
        this._caps = caps;
        this._num = num;
        if (!this._settings.get_boolean('alert-lock-keys'))
            return;
        if (capsChanged)
            this._show('Caps Lock', caps);
        else if (numChanged)
            this._show('Num Lock', num);
    }

    _show(name, on) {
        pushAlert(this._queue, SOURCE, {
            icon: 'input-keyboard-symbolic',
            title: name,
            detail: on ? 'On' : 'Off',
            tone: on ? 'warn' : 'normal',
        });
    }

    destroy() {
        this._keymap?.disconnect(this._changedId);
        this._keymap = null;
        removeAlertFrom(this._queue, SOURCE);
        this._queue = null;
        this._settings = null;
    }
}
