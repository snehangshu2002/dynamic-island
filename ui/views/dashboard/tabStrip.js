// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
// Adapted from Isle's expanded.js tab strip (_buildTabs, _syncTabs, _syncTabIcon, _longestName).

import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {EASE_OUT_CUBIC, SLIDE_DURATION, animationsOn, easeTo, icon} from './motion.js';

// How bright a tab's icon is: open, under the pointer, otherwise; eased over ICON_FADE ms.
const TAB_OPACITY = {open: 255, hover: 200, idle: 140};
const ICON_FADE = 150;
const ICON_SIZE = 16;
// Apple: feedback starts on press-down, not on release.
const PRESS_SCALE = 0.94;
const PRESS_MS = 80;
const RELEASE_MS = 120;

// Icon buttons in a pill; only the open tab shows its name, in a clip whose width eases open
// and shut so its neighbours slide over instead of jumping. The pill is as wide as it would be
// with the longest name open, so switching tabs never changes its size.
// entries: TAB_REGISTRY-shaped {id, title, icon, iconFill}; onSelect(id) on a click.
export class TabStrip {
    constructor(entries, onSelect) {
        this._onSelect = onSelect;
        this._activeId = null;
        this._entries = new Map();
        this.buttons = {};
        this.badges = {};

        this.actor = new St.BoxLayout({style_class: 'di-dash-tabs', reactive: true, x_align: Clutter.ActorAlign.CENTER});
        // The row sits centred in the (possibly wider) pill.
        this._row = new St.BoxLayout({style_class: 'di-dash-tabs-row', x_expand: true, x_align: Clutter.ActorAlign.CENTER});
        this.actor.add_child(this._row);
        for (const def of entries)
            this._add(def);
        this._mappedId = this.actor.connect('notify::mapped', () => {
            // Widths can only be measured on stage; the first time (and after each reopen)
            // they are settled without animation.
            if (this.actor.mapped)
                this._applyAll(false);
        });
    }

    _add(def) {
        // Fixed width: a count appearing on the corner must not widen the tab.
        const glyph = new St.Widget({layout_manager: new Clutter.BinLayout(), width: ICON_SIZE, y_align: Clutter.ActorAlign.CENTER});
        const gicons = [icon(def.icon), icon(def.iconFill ?? def.icon)];
        const tabIcon = new St.Icon({gicon: gicons[0], icon_size: ICON_SIZE, style_class: 'di-dash-tab-icon', opacity: TAB_OPACITY.idle});
        glyph.add_child(tabIcon);
        // Count (notifications, shelf items) on the icon's corner; layout-neutral offsets.
        const badge = new St.Label({
            text: '0', style_class: 'di-dash-badge', visible: false,
            x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.START,
        });
        badge.translation_x = 7;
        badge.translation_y = -5;
        glyph.add_child(badge);

        const name = new St.Label({text: def.title, style_class: 'di-dash-tab-label', x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.CENTER, opacity: 0});
        // Else the label is squeezed to the clip's width and shows "..." while it opens.
        name.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        const clip = new St.Widget({layout_manager: new Clutter.BinLayout(), clip_to_allocation: true, width: 0, y_align: Clutter.ActorAlign.CENTER});
        clip.add_child(name);
        const box = new St.BoxLayout({style_class: 'di-dash-tab-box'});
        box.add_child(glyph);
        box.add_child(clip);

        const button = new St.Button({style_class: 'di-dash-tab', child: box, can_focus: false, track_hover: true, accessible_name: def.title, y_align: Clutter.ActorAlign.CENTER});
        const entry = {def, button, glyph, icon: tabIcon, name, clip, badge, open: false, filled: false, gicons};

        button.set_pivot_point(0.5, 0.5);
        button.connect('clicked', () => this._onSelect(def.id));
        button.connect('notify::hover', () => this._syncIcon(entry));
        let pressed = false;
        const press = down => {
            if (pressed === down)
                return;
            pressed = down;
            const scale = down && animationsOn() ? PRESS_SCALE : 1;
            easeTo(button, {scale_x: scale, scale_y: scale}, down ? PRESS_MS : RELEASE_MS);
        };
        button.connect('button-press-event', (_a, event) => {
            if (event.get_button() === Clutter.BUTTON_PRIMARY)
                press(true);
            return Clutter.EVENT_PROPAGATE;
        });
        // A press dragged off the button must not leave it shrunk, hence leave-event too.
        const release = () => {
            press(false);
            return Clutter.EVENT_PROPAGATE;
        };
        button.connect('button-release-event', release);
        button.connect('leave-event', release);

        this._row.add_child(button);
        this._entries.set(def.id, entry);
        this.buttons[def.id] = button;
        this.badges[def.id] = badge;
    }

    visibleIds() {
        return [...this._entries.values()].filter(e => e.button.visible).map(e => e.def.id);
    }

    setVisible(id, visible) {
        const entry = this._entries.get(id);
        if (!entry)
            return;
        entry.button.visible = Boolean(visible);
        this._syncReserve();
    }

    setBadge(id, count) {
        const badge = this.badges[id];
        if (!badge)
            return;
        badge.text = count > 99 ? '99+' : String(count);
        badge.visible = count > 0;
    }

    // A narrow dashboard packs the strip tighter so every tab still fits.
    setTight(tight) {
        if (tight)
            this.actor.add_style_class_name('di-dash-tabs-tight');
        else
            this.actor.remove_style_class_name('di-dash-tabs-tight');
        this._applyAll(false);
    }

    setActive(id, animate = true) {
        if (!this._entries.has(id))
            return;
        this._activeId = id;
        this._applyAll(animate);
    }

    _measurable() {
        return Boolean(this.actor.get_stage());
    }

    _applyAll(animate) {
        for (const entry of this._entries.values()) {
            const open = entry.def.id === this._activeId;
            entry.open = open;
            if (open)
                entry.button.add_style_pseudo_class('checked');
            else
                entry.button.remove_style_pseudo_class('checked');
            // Drawn in lines; filled while open.
            if (entry.filled !== open) {
                entry.filled = open;
                entry.icon.gicon = entry.gicons[open ? 1 : 0];
            }
            this._syncName(entry, animate);
            this._syncIcon(entry);
        }
        this._syncReserve();
    }

    _syncName(entry, animate) {
        const {clip, name, open} = entry;
        // Unmeasurable until on stage: leave it shut; the mapped handler settles it.
        const width = open && this._measurable() ? name.get_preferred_width(-1)[1] : 0;
        const opacity = open && this._measurable() ? 255 : 0;
        if (animate && this.actor.mapped && animationsOn()) {
            easeTo(clip, {width}, SLIDE_DURATION, EASE_OUT_CUBIC);
            easeTo(name, {opacity}, SLIDE_DURATION);
        } else {
            clip.remove_all_transitions();
            name.remove_all_transitions();
            clip.width = width;
            name.opacity = opacity;
        }
    }

    _syncIcon(entry) {
        const opacity = TAB_OPACITY[entry.open ? 'open' : entry.button.hover ? 'hover' : 'idle'];
        if (entry.icon.opacity !== opacity)
            easeTo(entry.icon, {opacity}, ICON_FADE);
    }

    // The pill is as wide as with every shown tab closed plus the longest name, worked out from
    // the parts (not the live widths, which move while a name eases open).
    _syncReserve() {
        if (!this._measurable())
            return;
        let closed = 0;
        let longest = 0;
        let shown = 0;
        for (const e of this._entries.values()) {
            if (!e.button.visible)
                continue;
            shown++;
            closed += e.glyph.get_preferred_width(-1)[1] + e.button.get_theme_node().get_horizontal_padding();
            // Includes the label's own margin, its gap from the icon.
            longest = Math.max(longest, e.name.get_preferred_width(-1)[1]);
        }
        const spacing = this._row.get_theme_node().get_length('spacing');
        const pad = this.actor.get_theme_node().get_horizontal_padding();
        // `width`, not min_width: a centred actor is allocated its natural width.
        this.actor.width = Math.ceil(pad + closed + longest + spacing * Math.max(0, shown - 1));
    }

    destroy() {
        if (this._mappedId) {
            this.actor.disconnect(this._mappedId);
            this._mappedId = 0;
        }
    }
}
