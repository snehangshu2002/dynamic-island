// SPDX-License-Identifier: GPL-3.0-or-later
// Cross-fade adapted from Isle (island.js _showView), Copyright (C) 2026 zickrian.
// Adapted for Notchbar, 2026, snehangshu2002

import Clutter from 'gi://Clutter';

const FADE_OUT = 160;
const FADE_IN_DELAY = 120;
// The slide outlasts the fade a little, so the content settles as the shape does.
const SLIDE_EXTRA = 80;
// Positive is down. Growing, new content rises from below and the old drifts up; shrinking, the
// reverse. (Isle slides both the other way, with the shape's edge; we keep the island's rise.)
const SHIFT = 8;

/**
 * Swaps the island's content between two bins: the old actor fades out in `outgoing` while the
 * new one fades in. Interrupted, every actor carries on from its current opacity and offset, so
 * a quick swap back never blinks.
 */
export class ContentFade {
    constructor(content, outgoing) {
        this._content = content;
        this._outgoing = outgoing;
    }

    /** Takes `actor` out of the outgoing bin, back to rest, so it can be reparented now. */
    detach(actor) {
        if (!actor || this._outgoing.get_child() !== actor)
            return;
        actor.remove_all_transitions();
        this._outgoing.set_child(null);
        actor.set({opacity: 255, scale_x: 1, scale_y: 1, translation_y: 0});
    }

    /** Shows `actor` (or nothing). `growing` sets the slide direction; `[duration, mode]` the fade in. */
    show(actor, growing, [duration, mode]) {
        const old = this._content.get_child();
        if (old === actor)
            return;
        const shift = growing ? SHIFT : -SHIFT;

        // Still fading out: it comes back from where it is, without a blink.
        let from = {opacity: 0, translation_y: shift};
        let returning = false;
        if (actor && this._outgoing.get_child() === actor) {
            returning = actor.opacity > 0;
            if (returning)
                from = {opacity: actor.opacity, translation_y: actor.translation_y};
            actor.remove_all_transitions();
            this._outgoing.set_child(null);
        }

        this._content.set_child(null);
        if (old)
            this._fadeOut(old, -shift);
        if (!actor)
            return;

        this._content.set_child(actor);
        actor.remove_all_transitions();
        actor.set({...from, scale_x: 1, scale_y: 1});
        const delay = old && !returning ? FADE_IN_DELAY : 0;
        actor.ease({opacity: 255, delay, duration, mode});
        actor.ease({translation_y: 0, delay, duration: duration + SLIDE_EXTRA, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    _fadeOut(old, toY) {
        const prev = this._outgoing.get_child();
        if (prev)
            this.detach(prev);
        // Removing transitions keeps the current opacity and offset: an actor caught mid fade-in
        // turns around from there.
        old.remove_all_transitions();
        this._outgoing.set_child(old);
        old.ease({
            opacity: 0,
            translation_y: toY,
            duration: FADE_OUT,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                if (this._outgoing?.get_child() === old) {
                    this._outgoing.set_child(null);
                    old.set({opacity: 255, scale_x: 1, scale_y: 1, translation_y: 0});
                }
            },
        });
    }

    /** Ends every fade and empties both bins. */
    clear() {
        const out = this._outgoing.get_child();
        if (out)
            out.remove_all_transitions();
        this._outgoing.set_child(null);
        this._content.set_child(null);
        this._outgoing = null;
    }
}
