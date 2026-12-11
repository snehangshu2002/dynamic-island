// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian
// Adapted from Isle's expanded.js showPage; interruption handling is new.

import {EASE_OUT_CUBIC, SLIDE_DURATION, animationsOn} from './motion.js';

const SLIDE_DISTANCE = 48;

// Shows one of several stacked pages. A switch slides the old page out and the new one in from
// its side (48 px and a fade), and can be interrupted at any moment: a page still moving starts
// from where it is on screen, never from its logical end, so nothing jumps.
export class PageSlider {
    // `still`: pages that never slide (the shelf: its drop overlay reads the page's on-screen
    // position, which must not be 48 px off while it moves).
    constructor(pages, still = []) {
        this._pages = pages;
        this._still = new Set(still);
        this._dead = false;
        this._current = null;
        this._parking = false;
    }

    get current() {
        return this._current;
    }

    // `direction` is 1 when the new page lies after the old one, -1 before it.
    show(next, direction, animate) {
        const prev = this._current;
        // Set first: the stopped handlers below ask which page is current.
        this._current = next;
        if (prev === next && next.visible)
            return;
        // A page still leaving from an earlier switch goes now (A -> B -> C hides A at once).
        for (const page of this._pages) {
            if (page !== next && page !== prev)
                this._park(page);
        }
        if (!prev || prev === next || !animate || !animationsOn() || this._still.has(next) || this._still.has(prev)) {
            if (prev && prev !== next)
                this._park(prev);
            this._settle(next);
            return;
        }

        // Entering: a page that is still on screen (switched away and back mid-slide) resumes
        // from its live translation and opacity; a hidden one starts off to its side.
        const fresh = !next.visible;
        next.remove_all_transitions();
        if (fresh) {
            next.translation_x = direction * SLIDE_DISTANCE;
            next.opacity = 0;
            next.show();
        }
        next.ease({translation_x: 0, opacity: 255, duration: SLIDE_DURATION, mode: EASE_OUT_CUBIC});

        prev.remove_all_transitions();
        prev.ease({
            translation_x: -direction * SLIDE_DISTANCE,
            opacity: 0,
            duration: SLIDE_DURATION,
            mode: EASE_OUT_CUBIC,
            // Also fires when a later switch stops it; a page that came back is current again
            // and stays.
            onStopped: () => {
                if (prev !== this._current && !this._parking && !this._dead)
                    this._park(prev);
            },
        });
    }

    // Ends every slide at once, leaving only the current page.
    settle() {
        for (const page of this._pages) {
            if (page === this._current)
                this._settle(page);
            else
                this._park(page);
        }
    }

    destroy() {
        this._dead = true;
        for (const page of this._pages)
            page.remove_all_transitions();
    }

    _settle(page) {
        page.remove_all_transitions();
        page.translation_x = 0;
        page.opacity = 255;
        page.show();
    }

    _park(page) {
        this._parking = true;
        page.remove_all_transitions();
        this._parking = false;
        page.hide();
        page.translation_x = 0;
        page.opacity = 255;
    }
}
