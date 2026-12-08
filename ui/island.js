import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const ANIM_MS = 280;
const IDLE_SIZE = [120, 32];
const EXPANDED_SIZE = [360, 84];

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

        this._content = new St.Bin({
            style_class: 'di-island-content',
            x_expand: true,
            y_expand: true,
        });
        this.add_child(this._content);

        // Width is eased, so re-center on every change rather than computing the end x up front.
        this.connect('notify::width', () => this._reposition());
        this._settingsId = settings.connect('changed::top-margin', () => this._reposition());
        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._reposition());

        // trackFullscreen hides the island when the primary monitor has a fullscreen window.
        Main.layoutManager.addTopChrome(this, {
            affectsStruts: false,
            trackFullscreen: true,
        });
        this._reposition();
    }

    get expanded() {
        return this._expanded;
    }

    setContent(actor) {
        this._content.set_child(actor);
    }

    expand(size = EXPANDED_SIZE) {
        this._animateTo(size, true);
    }

    collapse(size = IDLE_SIZE) {
        this._animateTo(size, false);
    }

    _animateTo([width, height], expanded) {
        this._expanded = expanded;
        if (expanded)
            this.add_style_pseudo_class('expanded');
        else
            this.remove_style_pseudo_class('expanded');

        this.ease({
            width,
            height,
            duration: ANIM_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    _reposition() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const margin = this._settings.get_int('top-margin');
        this.set_position(
            Math.round(monitor.x + (monitor.width - this.width) / 2),
            monitor.y + margin);
    }

    destroy() {
        this.remove_all_transitions();
        this._settings.disconnect(this._settingsId);
        Main.layoutManager.disconnect(this._monitorsId);
        Main.layoutManager.removeChrome(this);
        super.destroy();
    }
});
