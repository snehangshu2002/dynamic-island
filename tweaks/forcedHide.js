// Keeps a GNOME actor hidden even though GNOME keeps re-syncing its visibility (calendar
// sections, the notification dot and the keyboard indicator all set `visible` from their
// own _sync()). Remembers what GNOME last asked for, so restore() puts that back instead
// of guessing.
export class ForcedHide {
    constructor(actor) {
        this._actor = actor;
        this._wanted = actor.visible;
        this._busy = false;
        this._notifyId = actor.connect('notify::visible', () => this._onVisible());
        this._destroyId = actor.connect('destroy', () => {
            this._actor = null;
        });
        this._hide();
    }

    _onVisible() {
        if (this._busy)
            return;
        this._wanted = this._actor.visible;
        if (this._actor.visible)
            this._hide();
    }

    _hide() {
        this._busy = true;
        this._actor.visible = false;
        this._busy = false;
    }

    restore() {
        const actor = this._actor;
        this._actor = null;
        if (!actor)
            return;
        actor.disconnect(this._notifyId);
        actor.disconnect(this._destroyId);
        actor.visible = this._wanted;
    }
}
