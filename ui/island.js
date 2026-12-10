import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {IslandFx} from './islandFx.js';
import {NotchEars} from './notchEars.js';
import {SplitPill} from './splitPill.js';

const IDLE_SIZE = [120, 32];
const EXPANDED_SIZE = [360, 84];
const SPLIT_GAP = 8;
const NUDGE_PX = 6;
const HIDE_MS = 250;
const CONTENT_RISE_PX = 4;

const A = Clutter.AnimationMode;
export const ANIMATION_STYLES = Object.freeze({
    macos: {grow: [380, A.EASE_OUT_BACK], shrink: [300, A.EASE_OUT_CUBIC], content: [200, A.EASE_OUT_QUAD], shine: true},
    fluid: {grow: [850, A.EASE_OUT_EXPO], shrink: [850, A.EASE_OUT_EXPO], content: [500, A.EASE_IN_OUT_SINE], shine: true},
    smooth: {grow: [300, A.EASE_OUT_CUBIC], shrink: [340, A.EASE_OUT_QUAD], content: [220, A.EASE_OUT_QUAD]},
    default: {grow: [250, A.EASE_OUT_BACK], shrink: [320, A.EASE_OUT_QUAD], content: [200, A.EASE_OUT_QUAD]},
    bouncy: {grow: [350, A.EASE_OUT_BACK], shrink: [320, A.EASE_OUT_BACK], content: [200, A.EASE_OUT_QUAD]},
    snappy: {grow: [200, A.EASE_OUT_EXPO], shrink: [220, A.EASE_OUT_EXPO], content: [150, A.EASE_OUT_QUAD]},
});

export const Island = GObject.registerClass(
class Island extends St.Widget {
    static getMonitorCount() {
        return Main.layoutManager.monitors.length;
    }

    _init(settings, options = {}) {
        super._init({
            style_class: 'di-island',
            reactive: true,
            track_hover: true,
            layout_manager: new Clutter.BinLayout(),
            width: IDLE_SIZE[0],
            height: IDLE_SIZE[1],
        });
        this._settings = settings;
        this._monitorIndex = options.monitorIndex ?? null;
        this._lastMonitor = null;
        this._expanded = false;
        this._targetSize = [...IDLE_SIZE];
        this._hoverBreathing = false;
        this._interactive = true;
        this._passthrough = false;
        this._hiddenBy = new Set();
        this._signals = [];
        this._pressRestoreId = 0;
        this._destroyed = false;

        this._fx = new IslandFx();
        this.add_child(this._fx);

        this._contentBox = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            y_expand: true,
            clip_to_allocation: true,
        });
        this._outgoing = new St.Bin({style_class: 'di-island-content', x_expand: true, y_expand: true});
        this._content = new St.Bin({style_class: 'di-island-content', x_expand: true, y_expand: true});
        this._contentBox.add_child(this._outgoing);
        this._contentBox.add_child(this._content);
        this.add_child(this._contentBox);

        this._privacyDots = new St.BoxLayout({
            style_class: 'di-privacy-dots',
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.START,
            x_expand: true,
            y_expand: true,
            visible: false,
        });
        this._privacyDotMap = {};
        for (const kind of ['mic', 'camera', 'screen']) {
            const dot = new St.Widget({style_class: `di-privacy-dot di-privacy-dot-${kind}`, visible: false});
            this._privacyDotMap[kind] = dot;
            this._privacyDots.add_child(dot);
        }
        this.add_child(this._privacyDots);

        // Page switcher: ‹ dots ›. Buttons stop the press, so using them never toggles the island.
        this._pageActions = null;
        this._dots = new St.BoxLayout({
            style_class: 'di-island-dots',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.END,
            x_expand: true,
            y_expand: true,
            // Not reactive itself: only its buttons take clicks, so the gaps between them
            // never block the controls of the view underneath.
            visible: false,
        });
        this._prevPage = this._pageArrow('‹', -1);
        this._nextPage = this._pageArrow('›', 1);
        this._dotRow = new St.BoxLayout({style_class: 'di-island-dot-row', y_align: Clutter.ActorAlign.CENTER});
        this._dots.add_child(this._prevPage);
        this._dots.add_child(this._dotRow);
        this._dots.add_child(this._nextPage);
        this.add_child(this._dots);

        this._split = new SplitPill();

        this._track(settings, 'changed::top-margin', () => this._reposition());
        if (this._hasKey('island-style'))
            this._track(settings, 'changed::island-style', () => { this._syncStyleMode(); this._reposition(); });
        if (this._hasKey('monitor-mode'))
            this._track(settings, 'changed::monitor-mode', () => { this._lastMonitor = null; this._reposition(); });
        this._track(Main.layoutManager, 'monitors-changed', () => { this._lastMonitor = null; this._reposition(); });
        this._track(global.display, 'notify::focus-window', () => this._onMonitorContextChanged());
        this._track(global.workspace_manager, 'active-workspace-changed', () => this._onMonitorContextChanged());
        if (Main.screenshotUI)
            this._track(Main.screenshotUI, 'notify::visible', () => this.setHidden('screenshot', Main.screenshotUI.visible));
        this._track(this, 'notify::hover', () => this._onHoverChanged());
        this._track(this, 'button-press-event', () => {
            if (this._interactive) this.pressFeedback();
            return Clutter.EVENT_PROPAGATE;
        });
        this._track(this, 'button-release-event', () => {
            this._releaseFeedback();
            return Clutter.EVENT_PROPAGATE;
        });

        Main.layoutManager.addTopChrome(this, {affectsStruts: false, trackFullscreen: true});
        this._ears = new NotchEars(this);
        this._syncStyleMode();
        this._reposition();
    }

    _hasKey(key) {
        return Boolean(this._settings?.settings_schema?.has_key?.(key));
    }

    _getStringSetting(key, fallback) {
        return this._hasKey(key) ? this._settings.get_string(key) : fallback;
    }

    _islandStyle() {
        return this._getStringSetting('island-style', 'notch');
    }

    _monitorMode() {
        return this._getStringSetting('monitor-mode', 'primary');
    }

    _targetMonitor() {
        const monitors = Main.layoutManager.monitors;
        if (this._monitorIndex !== null)
            return monitors[this._monitorIndex] ?? Main.layoutManager.primaryMonitor;
        if (this._monitorMode() === 'active')
            return monitors[global.display.get_current_monitor()] ?? Main.layoutManager.primaryMonitor;
        return Main.layoutManager.primaryMonitor;
    }

    _syncStyleMode() {
        const isNotch = this._islandStyle() === 'notch';
        if (isNotch) {
            this.add_style_pseudo_class('notch');
            this.remove_style_pseudo_class('pill');
        } else {
            this.add_style_pseudo_class('pill');
            this.remove_style_pseudo_class('notch');
        }
        this._ears?.setEnabled(isNotch);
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

    get secondaryActor() {
        return this._split;
    }

    get secondaryContent() {
        return this._split.content;
    }

    get canBeSeen() {
        return this.visible && !this._hiddenBy.has('screenshot');
    }

    setMonitorIndex(idx) {
        this._monitorIndex = idx ?? null;
        this._lastMonitor = null;
        this._reposition();
    }

    detachActor(actor) {
        if (!actor || this._outgoing.get_child() !== actor)
            return;
        actor.remove_all_transitions();
        this._outgoing.set_child(null);
        actor.set({opacity: 255, scale_x: 1, scale_y: 1, translation_y: 0});
    }

    setContent(actor) {
        const oldActor = this._content.get_child();
        if (oldActor === actor)
            return;
        if (actor)
            this.detachActor(actor);

        this._content.set_child(null);
        if (oldActor) {
            const prevOut = this._outgoing.get_child();
            if (prevOut)
                this.detachActor(prevOut);
            oldActor.remove_all_transitions();
            this._outgoing.set_child(oldActor);
            oldActor.set_pivot_point(0.5, 0.5);
            oldActor.ease({
                opacity: 0,
                scale_x: 0.95,
                scale_y: 0.95,
                duration: 120,
                mode: A.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._outgoing && this._outgoing.get_child() === oldActor) {
                        this._outgoing.set_child(null);
                        oldActor.set({scale_x: 1, scale_y: 1, opacity: 255, translation_y: 0});
                    }
                },
            });
        }
        if (!actor)
            return;

        this._content.set_child(actor);
        const [duration, mode] = this._style().content;
        actor.remove_all_transitions();
        actor.set_pivot_point(0.5, 0.5);
        actor.set({opacity: 0, translation_y: CONTENT_RISE_PX, scale_x: 0.95, scale_y: 0.95});
        actor.ease({opacity: 255, translation_y: 0, scale_x: 1, scale_y: 1, delay: 50, duration, mode});
    }

    _pageArrow(text, step) {
        const button = new St.Button({
            style_class: 'di-island-page-arrow',
            label: text,
            can_focus: false,
            y_align: Clutter.ActorAlign.CENTER,
        });
        button.connect('clicked', () => this._pageActions?.step(step));
        return button;
    }

    // actions: {select(index), step(direction)}; the island only knows page positions.
    setPageActions(actions) {
        this._pageActions = actions;
    }

    setPages(count, index, show) {
        const visible = show && count > 1 && index >= 0;
        this._dots.visible = visible;
        // Leave a strip under the content for the switcher, so it never sits on a view's
        // bottom controls (the AI entry, tray icons).
        for (const bin of [this._content, this._outgoing]) {
            if (visible)
                bin.add_style_class_name('di-island-content-paged');
            else
                bin.remove_style_class_name('di-island-content-paged');
        }
        if (!visible)
            return;
        while (this._dotRow.get_n_children() < count) {
            const i = this._dotRow.get_n_children();
            const hit = new St.Button({
                style_class: 'di-island-dot-hit',
                can_focus: false,
                child: new St.Widget({style_class: 'di-island-dot', y_align: Clutter.ActorAlign.CENTER}),
            });
            hit.connect('clicked', () => this._pageActions?.select(i));
            this._dotRow.add_child(hit);
        }
        this._dotRow.get_children().forEach((hit, i) => {
            hit.visible = i < count;
            if (i === index)
                hit.child.add_style_pseudo_class('active');
            else
                hit.child.remove_style_pseudo_class('active');
        });
    }

    setPrivacyDots({mic = false, camera = false, screen = false} = {}) {
        const state = {mic, camera, screen};
        let any = false;
        for (const [kind, dot] of Object.entries(this._privacyDotMap)) {
            const active = Boolean(state[kind]);
            if (active)
                any = true;
            if (active === dot.visible)
                continue;
            dot.visible = active;
            dot.remove_all_transitions();
            if (active) {
                dot.set_pivot_point(0.5, 0.5);
                dot.set({opacity: 255, scale_x: 1, scale_y: 1});
                dot.ease({
                    opacity: 165,
                    scale_x: 0.85,
                    scale_y: 0.85,
                    duration: 1100,
                    mode: A.EASE_IN_OUT_SINE,
                    repeatCount: -1,
                    autoReverse: true,
                });
            } else {
                dot.set({opacity: 255, scale_x: 1, scale_y: 1});
            }
        }
        this._privacyDots.visible = any;
    }

    setGlow(color) {
        this._fx.setGlow(color);
    }

    setSecondary(actor, size = null) {
        const wasShown = this._split.shown;
        const prevW = this._split.targetWidth;
        const prevH = this._split.targetHeight;
        this.detachActor(actor);
        if (this._content.get_child() === actor)
            this._content.set_child(null);
        this._split.setContent(actor, size);
        if (!wasShown && !this._split.shown)
            return;
        if (wasShown === this._split.shown && prevW === this._split.targetWidth && prevH === this._split.targetHeight)
            return;
        const [w, h] = this._currentGoalSize();
        const layout = this._computeLayout(w, h);
        if (!layout)
            return;
        if (!wasShown && this._split.shown)
            this._split.set_position(this.x + Math.round(this.width), layout.splitY);
        this.ease({x: layout.x, duration: 220, mode: A.EASE_OUT_QUAD});
        this._easeSplit(layout, 220, A.EASE_OUT_QUAD);
    }

    setInteractive(interactive) {
        this._interactive = interactive;
        if (!interactive)
            this._hoverBreathing = false;
        this._syncReactive();
    }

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
        this.ease({opacity: now ? 0 : 255, duration: HIDE_MS, mode: A.EASE_OUT_QUAD});
        this._split.setHidden(now);
    }

    // Faded out for any reason (idle, screenshot UI); still mapped while it is.
    get hidden() {
        return this._hiddenBy.size > 0;
    }

    isHiddenBy(reason) {
        return this._hiddenBy.has(reason);
    }

    setPassthrough(on) {
        this._passthrough = Boolean(on);
        this._syncReactive();
    }

    _syncReactive() {
        this.reactive = this._interactive && this._hiddenBy.size === 0 && !this._passthrough;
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
        let [w, h] = size;
        // Collapsed in notch mode it is part of the top bar, so it takes the bar's exact height
        // (views ask for 32, which is GNOME's default but not every theme's).
        const barH = Main.panel?.height ?? 0;
        if (this._islandStyle() === 'notch' && barH > 0 && this._monitorIndex === null)
            h = barH;
        this._animateTo([w, h], false);
    }

    // The top bar is solid black (a maximized window or the overview): the notch is already
    // fused with it, so the ears that blend it into the wallpaper go away.
    setBarSolid(solid) {
        this._ears?.setBarSolid(solid);
    }

    // A notch is fixed to the top edge of the screen, so it shrinks toward the top instead
    // of its centre; a floating pill shrinks about its centre.
    _pressPivot() {
        this.set_pivot_point(0.5, this.has_style_pseudo_class('notch') ? 0 : 0.5);
    }

    pressFeedback() {
        this._clearPressTimer();
        this._pressPivot();
        this.remove_transition('scale-x');
        this.remove_transition('scale-y');
        this.ease({scale_x: 0.97, scale_y: 0.97, duration: 80, mode: A.EASE_OUT_QUAD});
        this._pressRestoreId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._pressRestoreId = 0;
            this._releaseFeedback();
            return GLib.SOURCE_REMOVE;
        });
    }

    _releaseFeedback() {
        this._clearPressTimer();
        this._pressPivot();
        this.ease({scale_x: 1, scale_y: 1, duration: 100, mode: A.EASE_OUT_QUAD});
    }

    _clearPressTimer() {
        if (this._pressRestoreId) {
            GLib.source_remove(this._pressRestoreId);
            this._pressRestoreId = 0;
        }
    }

    nudge() {
        if (this._style().shine) {
            this._fx.shine();
            return;
        }
        this.remove_transition('translation-y');
        this.ease({
            translation_y: -NUDGE_PX,
            duration: 110,
            mode: A.EASE_OUT_QUAD,
            onComplete: () => {
                if (!this._destroyed)
                    this.ease({translation_y: 0, duration: 200, mode: A.EASE_OUT_BACK});
            },
        });
    }

    _style() {
        const name = this._settings.get_string('animation-style');
        return ANIMATION_STYLES[name] ?? ANIMATION_STYLES.macos;
    }

    _currentGoalSize() {
        const [w, h] = this._targetSize;
        return this._hoverBreathing ? [w + 6, h + 2] : [w, h];
    }

    _computeLayout(width, height) {
        const monitor = this._targetMonitor();
        if (!monitor)
            return null;
        this._lastMonitor = monitor;
        const margin = this._islandStyle() === 'notch' ? 0 : this._settings.get_int('top-margin');
        const splitW = this._split.targetWidth;
        const splitH = this._split.targetHeight;
        const total = width + (splitW > 0 ? SPLIT_GAP + splitW : 0);
        const x = Math.round(monitor.x + (monitor.width - total) / 2);
        const y = monitor.y + margin;
        const splitX = x + Math.round(width) + (splitW > 0 ? SPLIT_GAP : 0);
        const splitY = Math.round(y + (height - splitH) / 2);
        return {x, y, width, height, splitX, splitY};
    }

    _easeSplit(layout, duration, mode) {
        this._split.ease({x: layout.splitX, y: layout.splitY, duration, mode});
    }

    _onHoverChanged() {
        const want = this.hover && !this._expanded && this._interactive &&
            !this._settings.get_boolean('expand-on-hover');
        if (want === this._hoverBreathing)
            return;
        this._hoverBreathing = want;
        const [w, h] = this._currentGoalSize();
        const layout = this._computeLayout(w, h);
        if (!layout)
            return;
        this.ease({x: layout.x, width: w, height: h, duration: 180, mode: A.EASE_OUT_QUAD});
        this._easeSplit(layout, 180, A.EASE_OUT_QUAD);
    }

    _onMonitorContextChanged() {
        if (this._monitorIndex !== null || this._monitorMode() !== 'active')
            return;
        const monitor = this._targetMonitor();
        if (!monitor || monitor === this._lastMonitor)
            return;
        const [w, h] = this._currentGoalSize();
        const layout = this._computeLayout(w, h);
        if (!layout)
            return;
        this.ease({x: layout.x, y: layout.y, duration: 280, mode: A.EASE_OUT_CUBIC});
        this._easeSplit(layout, 280, A.EASE_OUT_CUBIC);
    }

    _animateTo([width, height], expanded) {
        this._expanded = expanded;
        if (expanded)
            this.add_style_pseudo_class('expanded');
        else
            this.remove_style_pseudo_class('expanded');

        const [fromW, fromH] = this._targetSize;
        const wasBreathing = this._hoverBreathing;
        this._hoverBreathing = false;
        if (width === fromW && height === fromH && !wasBreathing)
            return;
        this._targetSize = [width, height];
        const layout = this._computeLayout(width, height);
        const growing = width * height >= fromW * fromH;
        const [duration, mode] = growing ? this._style().grow : this._style().shrink;
        if (layout) {
            this.ease({x: layout.x, width, height, duration, mode});
            this._easeSplit(layout, duration, mode);
        } else {
            this.ease({width, height, duration, mode});
        }
    }

    _reposition() {
        const [w, h] = this._currentGoalSize();
        const layout = this._computeLayout(w, h);
        if (!layout)
            return;
        this.remove_transition('x');
        this.remove_transition('y');
        this.set_position(layout.x, layout.y);
        this._split.remove_transition('x');
        this._split.remove_transition('y');
        this._split.set_position(layout.splitX, layout.splitY);
    }

    destroy() {
        this._destroyed = true;
        this._pageActions = null;
        this._clearPressTimer();
        for (const [obj, id] of this._signals)
            obj.disconnect(id);
        this._signals = [];
        for (const dot of Object.values(this._privacyDotMap))
            dot.remove_all_transitions();
        const out = this._outgoing.get_child();
        if (out)
            out.remove_all_transitions();
        this._outgoing.set_child(null);
        this._content.set_child(null);
        this.remove_all_transitions();
        this._ears?.destroy();
        this._ears = null;
        this._split?.destroy();
        this._split = null;
        Main.layoutManager.removeChrome(this);
        super.destroy();
    }
});
