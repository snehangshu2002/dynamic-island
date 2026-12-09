import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const FADE_MS = 220;

// The small second pill beside the island that shows another activity's compact view
// (e.g. a running task next to media). Not reactive: clicks pass through to the desktop.
// The Island owns its position, so both stay centred as one group.
export const SplitPill = GObject.registerClass(
class SplitPill extends St.Widget {
    _init() {
        super._init({
            style_class: 'di-island di-island-secondary',
            reactive: false,
            layout_manager: new Clutter.BinLayout(),
            width: 0,
            height: 32,
            opacity: 0,
            visible: false,
        });
        this._content = new St.Bin({
            style_class: 'di-island-content',
            x_expand: true,
            y_expand: true,
        });
        this.add_child(this._content);
        this._shown = false;
        this._hidden = false;

        Main.layoutManager.addTopChrome(this, {
            affectsStruts: false,
            trackFullscreen: true,
        });
    }

    get shown() {
        return this._shown;
    }

    // Width the island should reserve for this pill when centring the group.
    get reservedWidth() {
        return this._shown ? this.width : 0;
    }

    get content() {
        return this._content.get_child();
    }

    // Detach immediately so the actor can be reparented in the same frame; only the empty
    // pill shell fades out.
    setContent(actor, size = null) {
        if (this._content.get_child() !== actor)
            this._content.set_child(actor);

        if (actor && size) {
            const appearing = !this._shown;
            this._shown = true;
            if (appearing) {
                // Start narrow so it grows out of the island instead of popping in.
                this.remove_all_transitions();
                this.set({width: 0, height: size[1], visible: true});
            }
            this.ease({
                width: size[0],
                height: size[1],
                opacity: this._hidden ? 0 : 255,
                duration: FADE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        } else if (this._shown) {
            this._shown = false;
            this.ease({
                width: 0,
                opacity: 0,
                duration: FADE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (!this._shown)
                        this.visible = false;
                },
            });
        }
    }

    // Follows the island when it hides (screenshot UI, idle auto-hide).
    setHidden(hidden) {
        this._hidden = hidden;
        if (this._shown) {
            this.ease({
                opacity: hidden ? 0 : 255,
                duration: FADE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }

    destroy() {
        this.remove_all_transitions();
        this._content.set_child(null);
        Main.layoutManager.removeChrome(this);
        super.destroy();
    }
});
