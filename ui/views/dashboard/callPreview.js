// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
// Adapted for Dynamic Island from Isle's call page (WindowPreview): same crop maths and corner mask,
// written as a plain wrapper instead of a GObject subclass.

import Cairo from 'cairo';
import Clutter from 'gi://Clutter';
import St from 'gi://St';

const HEIGHT = 150;
const MIN_WIDTH = 190;
const MAX_WIDTH = 260;
const PLACEHOLDER_WIDTH = 190;
const RADIUS = 14;

function roundedRect(cr, x, y, width, height, radius) {
    cr.newSubPath();
    cr.arc(x + width - radius, y + radius, radius, -Math.PI / 2, 0);
    cr.arc(x + width - radius, y + height - radius, radius, 0, Math.PI / 2);
    cr.arc(x + radius, y + height - radius, radius, Math.PI / 2, Math.PI);
    cr.arc(x + radius, y + radius, radius, Math.PI, 1.5 * Math.PI);
    cr.closePath();
}

function uiScale() {
    return St.ThemeContext.get_for_stage(global.stage).scale_factor;
}

// A live copy of a window, drawn by the shell from what is on screen already: nothing is captured, and the
// copy only exists while it is shown (update(null) destroys it). Without a window it shows the app's icon.
// The corners are rounded by painting the island's black over them, which is cheap and needs no shader.
export class CallPreview {
    constructor() {
        this._width = PLACEHOLDER_WIDTH;
        this._window = null;
        this._windowActor = null;
        this._clone = null;
        this._sizeId = 0;
        this._actorDestroyId = 0;

        this.actor = new St.Widget({
            style_class: 'di-dash-call-preview',
            layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: true,
            x_expand: false,
            y_expand: false,
        });
        this._view = new St.Widget({layout_manager: new Clutter.FixedLayout(), x_expand: true, y_expand: true});
        this._placeholder = new St.Bin({x_expand: true, y_expand: true, child: new St.Icon({icon_size: 44}),
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this._corners = new St.DrawingArea({x_expand: true, y_expand: true});
        this._corners.connect('repaint', area => this._repaintCorners(area));
        for (const child of [this._view, this._placeholder, this._corners])
            this.actor.add_child(child);
        this._applySize();
    }

    // Shows `window` live, or else `gicon`.
    update(window, gicon) {
        if (window !== this._window) {
            this._detach();
            if (window)
                this._attach(window);
        }
        const live = Boolean(this._clone);
        this._view.visible = live;
        this._placeholder.visible = !live;
        this._placeholder.child.gicon = gicon;
        if (!live)
            this._setWidth(PLACEHOLDER_WIDTH);
    }

    _attach(window) {
        const windowActor = window.get_compositor_private();
        if (!windowActor)
            return;
        this._window = window;
        this._windowActor = windowActor;
        this._clone = new Clutter.Clone({source: windowActor});
        this._view.add_child(this._clone);
        this._sizeId = window.connect('size-changed', () => this._layout());
        // The window going away takes its actor along: drop the copy first.
        this._actorDestroyId = windowActor.connect('destroy', () => this.update(null, this._placeholder.child.gicon));
        this._layout();
    }

    _detach() {
        if (this._window && this._sizeId)
            this._window.disconnect(this._sizeId);
        if (this._windowActor && this._actorDestroyId)
            this._windowActor.disconnect(this._actorDestroyId);
        this._sizeId = 0;
        this._actorDestroyId = 0;
        this._clone?.destroy();
        this._clone = null;
        this._window = null;
        this._windowActor = null;
    }

    // Fills the preview with the window's frame (not its shadow), centred and cropped.
    _layout() {
        if (!this._clone)
            return;
        const frame = this._window.get_frame_rect();
        const buffer = this._window.get_buffer_rect();
        if (frame.width <= 0 || frame.height <= 0)
            return;
        const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(HEIGHT * frame.width / frame.height)));
        this._setWidth(width);
        // On the stage, in its pixels, as the window's frame is.
        const [stageWidth, stageHeight] = [width * uiScale(), HEIGHT * uiScale()];
        const scale = Math.max(stageWidth / frame.width, stageHeight / frame.height);
        this._clone.set_size(Math.round(buffer.width * scale), Math.round(buffer.height * scale));
        this._clone.set_position(
            Math.round((buffer.x - frame.x) * scale - (frame.width * scale - stageWidth) / 2),
            Math.round((buffer.y - frame.y) * scale - (frame.height * scale - stageHeight) / 2));
    }

    _setWidth(width) {
        if (width === this._width)
            return;
        this._width = width;
        this._applySize();
    }

    _applySize() {
        this.actor.set_size(Math.round(this._width * uiScale()), Math.round(HEIGHT * uiScale()));
        this._corners.queue_repaint();
    }

    _repaintCorners(area) {
        const cr = area.get_context();
        const [width, height] = area.get_surface_size();
        const scale = uiScale();
        const radius = RADIUS * scale, edge = scale / 2;
        try {
            cr.rectangle(0, 0, width, height);
            roundedRect(cr, 0, 0, width, height, radius);
            cr.setFillRule(Cairo.FillRule.EVEN_ODD);
            cr.setSourceRGBA(0, 0, 0, 1);
            cr.fill();
            roundedRect(cr, edge, edge, width - 2 * edge, height - 2 * edge, radius - edge);
            cr.setSourceRGBA(1, 1, 1, 0.1);
            cr.setLineWidth(scale);
            cr.stroke();
        } finally {
            cr.$dispose();
        }
    }

    destroy() {
        this._detach();
        this.actor.destroy();
    }
}
