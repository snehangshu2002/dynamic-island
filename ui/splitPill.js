import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const FADE_MS = 220;
const DEFAULT_HEIGHT = 34;

// The small circular second pill beside the island (Pill mode only) showing another
// live activity's badge view (e.g. a running task next to media). Supports click to swap.
// The Island owns its position, so both stay centred as one group.
export const SplitPill = GObject.registerClass(
class SplitPill extends St.Widget {
    _init(options = {}) {
        super._init({
            style_class: 'di-island di-island-secondary',
            reactive: false,
            track_hover: true,
            layout_manager: new Clutter.BinLayout(),
            width: 0,
            height: DEFAULT_HEIGHT,
            opacity: 0,
            visible: false,
        });
        this._content = new St.Bin({
            style_class: 'di-island-secondary-content',
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._content);
        this._shown = false;
        this._hidden = false;
        this._targetSize = [0, DEFAULT_HEIGHT];
        this._onClick = options.onClick ?? null;
        this._pressId = this.connect('button-press-event', (_a, event) => {
            if (!this._onClick)
                return Clutter.EVENT_PROPAGATE;
            this._onClick(event);
            return Clutter.EVENT_STOP;
        });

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

    get targetWidth() {
        return this._shown ? this._targetSize[0] : 0;
    }

    get targetHeight() {
        return this._targetSize[1];
    }

    get content() {
        return this._content.get_child();
    }

    setOnClick(cb) {
        this._onClick = cb ?? null;
    }

    _syncReactive() {
        this.reactive = this._shown && !this._hidden;
    }

    // Detach immediately so the actor can be reparented in the same frame; only the empty
    // pill shell fades out.
    setContent(actor, size = null) {
        if (this._content.get_child() !== actor)
            this._content.set_child(actor);

        if (actor && size) {
            const appearing = !this._shown;
            this._shown = true;
            this._targetSize = [size[0], size[1]];
            this._syncReactive();
            if (appearing) {
                // Start narrow at the island's edge so it detaches smoothly.
                this.remove_all_transitions();
                this.set_pivot_point(0.5, 0.5);
                this.set({
                    width: 0,
                    height: size[1],
                    scale_x: 0.85,
                    scale_y: 0.85,
                    opacity: 0,
                    visible: true,
                });
            }
            this.ease({
                width: size[0],
                height: size[1],
                scale_x: 1,
                scale_y: 1,
                opacity: this._hidden ? 0 : 255,
                duration: FADE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        } else if (this._shown) {
            this._shown = false;
            this._targetSize = [0, this._targetSize[1]];
            this._syncReactive();
            this.set_pivot_point(0.5, 0.5);
            this.ease({
                width: 0,
                scale_x: 0.85,
                scale_y: 0.85,
                opacity: 0,
                duration: FADE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (!this._shown) {
                        this.visible = false;
                        this.set({scale_x: 1, scale_y: 1});
                    }
                },
            });
        }
    }

    // Follows the island when it hides (screenshot UI, idle auto-hide).
    setHidden(hidden) {
        this._hidden = hidden;
        this._syncReactive();
        if (this._shown) {
            this.ease({
                opacity: hidden ? 0 : 255,
                duration: FADE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }

    destroy() {
        if (this._pressId) {
            this.disconnect(this._pressId);
            this._pressId = 0;
        }
        this.remove_all_transitions();
        this._content.set_child(null);
        Main.layoutManager.removeChrome(this);
        super.destroy();
    }
});
