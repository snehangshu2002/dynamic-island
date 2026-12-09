import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SplitPill} from './splitPill.js';

const IDLE_SIZE = [120, 32];
const EXPANDED_SIZE = [360, 84];
const SPLIT_GAP = 12;
const NUDGE_PX = 6;
const HIDE_MS = 250;

// Growing is quicker than shrinking: opening should feel responsive, closing calm.
// [durationMs, mode] for each direction.
const A = Clutter.AnimationMode;
export const ANIMATION_STYLES = Object.freeze({
    smooth: {grow: [300, A.EASE_OUT_CUBIC], shrink: [340, A.EASE_OUT_QUAD]},
    default: {grow: [250, A.EASE_OUT_BACK], shrink: [320, A.EASE_OUT_QUAD]},
    bouncy: {grow: [350, A.EASE_OUT_BACK], shrink: [320, A.EASE_OUT_BACK]},
    snappy: {grow: [200, A.EASE_OUT_EXPO], shrink: [220, A.EASE_OUT_EXPO]},
});

export const Island = GObject.registerClass(
class Island extends St.Widget {
    _init(settings) {
        super._init({
            style_class: 'di-island',
            reactive: true,
            track_hover: true,
            layout_manager: new Clutter.BinLayout(),
            width: IDLE_SIZE[0],
            height: IDLE_SIZE[1],
        });
        this._settings = settings;
        this._expanded = false;
        this._targetSize = [...IDLE_SIZE];
        this._interactive = true;
        this._hiddenBy = new Set();
        this._signals = [];

        this._content = new St.Bin({
            style_class: 'di-island-content',
            x_expand: true,
            y_expand: true,
        });
        this.add_child(this._content);

        this._split = new SplitPill();

        // Widths are eased, so re-center on every change rather than computing the end x up front.
        this._track(this, 'notify::width', () => this._reposition());
        this._track(this, 'notify::height', () => this._reposition());
        this._track(this._split, 'notify::width', () => this._reposition());
        this._track(this._split, 'notify::height', () => this._reposition());
        this._track(settings, 'changed::top-margin', () => this._reposition());
        this._track(Main.layoutManager, 'monitors-changed', () => this._reposition());

        // GNOME 46 ui/screenshot.js: ScreenshotUI shows itself with `visible = true` in open()
        // and hides in _finishClosing(), so notify::visible covers open and close.
        if (Main.screenshotUI) {
            this._track(Main.screenshotUI, 'notify::visible',
                () => this.setHidden('screenshot', Main.screenshotUI.visible));
        }

        // trackFullscreen hides the island when the primary monitor has a fullscreen window.
        Main.layoutManager.addTopChrome(this, {
            affectsStruts: false,
            trackFullscreen: true,
        });
        this._reposition();
    }

    _track(obj, signal, callback) {
        this._signals.push([obj, obj.connect(signal, callback)]);
    }

    get expanded() {
        return this._expanded;
    }

    get content() {
        return this._content.get_child();
    }

    // The split pill actor itself, for hit tests (a click on it is a click on the island).
    get secondaryActor() {
        return this._split;
    }

    get secondaryContent() {
        return this._split.content;
    }

    // False while something (screenshot UI) means the island can't be seen even though
    // the actor is visible.
    get canBeSeen() {
        return this.visible && !this._hiddenBy.has('screenshot');
    }

    setContent(actor) {
        if (this._content.get_child() !== actor)
            this._content.set_child(actor);
    }

    // Compact view of a second activity, shown in its own pill beside this one.
    setSecondary(actor, size = null) {
        this._split.setContent(actor, size);
        this._reposition();
    }

    // Whether the island should take clicks/hover. Idle pills pass clicks through.
    setInteractive(interactive) {
        this._interactive = interactive;
        this._syncReactive();
    }

    // Reasons stack (screenshot UI open, idle auto-hide); the island shows when none apply.
    setHidden(reason, hidden) {
        const was = this._hiddenBy.size > 0;
        if (hidden)
            this._hiddenBy.add(reason);
        else
            this._hiddenBy.delete(reason);
        const now = this._hiddenBy.size > 0;
        this._syncReactive();
        if (was === now)
            return;
        this.ease({
            opacity: now ? 0 : 255,
            duration: HIDE_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        this._split.setHidden(now);
    }

    isHiddenBy(reason) {
        return this._hiddenBy.has(reason);
    }

    _syncReactive() {
        this.reactive = this._interactive && this._hiddenBy.size === 0;
    }

    setPinned(pinned) {
        if (pinned)
            this.add_style_pseudo_class('pinned');
        else
            this.remove_style_pseudo_class('pinned');
    }

    expand(size = EXPANDED_SIZE) {
        this._animateTo(size, true);
    }

    collapse(size = IDLE_SIZE) {
        this._animateTo(size, false);
    }

    // A short hop when a new activity takes over, so the change is noticed.
    nudge() {
        this.remove_transition('translation-y');
        this.ease({
            translation_y: -NUDGE_PX,
            duration: 110,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => this.ease({
                translation_y: 0,
                duration: 200,
                mode: Clutter.AnimationMode.EASE_OUT_BACK,
            }),
        });
    }

    _style() {
        const name = this._settings.get_string('animation-style');
        return ANIMATION_STYLES[name] ?? ANIMATION_STYLES.default;
    }

    _animateTo([width, height], expanded) {
        this._expanded = expanded;
        if (expanded)
            this.add_style_pseudo_class('expanded');
        else
            this.remove_style_pseudo_class('expanded');

        // Compare with where the running animation is heading, not the current frame.
        const [fromW, fromH] = this._targetSize;
        if (width === fromW && height === fromH)
            return;
        this._targetSize = [width, height];
        const growing = width * height >= fromW * fromH;
        const [duration, mode] = growing ? this._style().grow : this._style().shrink;
        this.ease({width, height, duration, mode});
    }

    _reposition() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const margin = this._settings.get_int('top-margin');
        const splitW = this._split.reservedWidth;
        const total = this.width + (splitW > 0 ? SPLIT_GAP + splitW : 0);
        const x = Math.round(monitor.x + (monitor.width - total) / 2);
        this.set_position(x, monitor.y + margin);
        // Vertically centred on the island so pills of different heights line up.
        this._split.set_position(
            x + Math.round(this.width) + SPLIT_GAP,
            Math.round(monitor.y + margin + (this.height - this._split.height) / 2));
    }

    destroy() {
        for (const [obj, id] of this._signals)
            obj.disconnect(id);
        this._signals = [];
        this.remove_all_transitions();
        this._split.destroy();
        this._split = null;
        Main.layoutManager.removeChrome(this);
        super.destroy();
    }
});
