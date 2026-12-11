import Clutter from 'gi://Clutter';

// Ctrl+Tab / Ctrl+Shift+Tab step through the shown tabs (wrapping); Ctrl+1..9 jump to one.
// Hooked only while the dashboard is open, and on the actor holding the modal grab (the island,
// which sits above the dashboard): under a grab the stage's own handlers and the dashboard's
// actors never see key events, and the grab is only taken after the dashboard opens, so the
// owner calls setHooked(true) again once it has it.
// host: {actor, shown() -> ids, current() -> id, select(id), enabled() -> bool}
export class TabKeys {
    constructor(host) {
        this._host = host;
        this._id = 0;
        this._target = null;
    }

    setHooked(on) {
        this._unhook();
        if (!on)
            return;
        const grab = global.stage.get_grab_actor?.();
        this._target = grab && grab.contains(this._host.actor) ? grab : global.stage;
        this._id = this._target.connect('captured-event', (_t, event) => this._onEvent(event));
    }

    _unhook() {
        if (this._id) {
            try {
                this._target.disconnect(this._id);
            } catch {
                // The grab actor is already gone.
            }
        }
        this._id = 0;
        this._target = null;
    }

    destroy() {
        this.setHooked(false);
    }

    _onEvent(event) {
        const {actor, shown, current, select, enabled} = this._host;
        if (event.type() !== Clutter.EventType.KEY_PRESS || !enabled())
            return Clutter.EVENT_PROPAGATE;
        const state = event.get_state();
        const {CONTROL_MASK, SHIFT_MASK, MOD1_MASK, SUPER_MASK} = Clutter.ModifierType;
        if (!(state & CONTROL_MASK) || (state & (MOD1_MASK | SUPER_MASK)))
            return Clutter.EVENT_PROPAGATE;
        // Only while the keyboard is on the island or inside the dashboard.
        const focus = global.stage.get_key_focus();
        if (focus && !focus.contains(actor) && !actor.contains(focus))
            return Clutter.EVENT_PROPAGATE;
        const key = event.get_key_symbol();
        const ids = shown();
        let target = null;
        if (key === Clutter.KEY_Tab || key === Clutter.KEY_ISO_Left_Tab) {
            const back = key === Clutter.KEY_ISO_Left_Tab || (state & SHIFT_MASK);
            const at = Math.max(0, ids.indexOf(current()));
            target = ids[(at + (back ? -1 : 1) + ids.length) % ids.length];
        } else if (key >= Clutter.KEY_1 && key <= Clutter.KEY_9) {
            target = ids[key - Clutter.KEY_1];
        }
        if (!target)
            return Clutter.EVENT_PROPAGATE;
        select(target);
        return Clutter.EVENT_STOP;
    }
}
