import GLib from 'gi://GLib';

import {Priority} from '../core/activityQueue.js';

const ACTIVITY_ID = 'timer';
const SOURCE = 'timer';
const VIEW = 'timer';
const FINISH_DISMISS_SEC = 10;

/**
 * Built-in countdown / Pomodoro timer provider. Pushes a sticky 'timer' activity
 * at Priority.TIMER (15) so it coexists with Media in the Split Pill. No UI here.
 */
export class TimerProvider {
    constructor(queue) {
        this._queue = queue;
        this._state = null;
        this._tickId = 0;
        this._dismissId = 0;

        this.actions = {
            start: (sec, label) => this.start(sec, label),
            togglePause: () => this.togglePause(),
            addMinutes: mins => this.addMinutes(mins),
            reset: () => this.reset(),
            dismiss: () => this.dismiss(),
        };
    }

    start(sec, label = '') {
        const total = Math.round(Number(sec));
        if (!Number.isFinite(total) || total <= 0)
            return;
        this._clearTimers();
        this._state = {
            state: 'running',
            remainingSec: total,
            totalSec: total,
            label: label ? String(label) : '',
        };
        this._push();
        this._startTick();
    }

    pause() {
        if (!this._state || this._state.state !== 'running')
            return;
        this._stopTick();
        this._state.state = 'paused';
        this._push();
    }

    resume() {
        if (!this._state || this._state.state !== 'paused' || this._state.remainingSec <= 0)
            return;
        this._state.state = 'running';
        this._push();
        this._startTick();
    }

    togglePause() {
        if (!this._state)
            return;
        if (this._state.state === 'running')
            this.pause();
        else if (this._state.state === 'paused')
            this.resume();
    }

    addMinutes(mins = 1) {
        if (!this._state)
            return;
        const delta = Math.round((Number(mins) || 0) * 60);
        if (delta === 0)
            return;
        if (this._state.state === 'finished') {
            if (delta < 0)
                return;
            this._stopDismiss();
            this._state.state = 'running';
            this._state.remainingSec = delta;
            this._state.totalSec = Math.max(this._state.totalSec, delta);
            this._push();
            this._startTick();
            return;
        }
        this._state.remainingSec = Math.max(1, this._state.remainingSec + delta);
        this._state.totalSec = Math.max(this._state.totalSec, this._state.remainingSec);
        this._push();
    }

    reset() {
        if (!this._state)
            return;
        this._clearTimers();
        this._state.state = 'paused';
        this._state.remainingSec = this._state.totalSec;
        this._push();
    }

    dismiss() {
        this._clearTimers();
        this._state = null;
        this._queue?.remove(ACTIVITY_ID);
    }

    _startTick() {
        if (this._tickId)
            return;
        this._tickId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (!this._state || this._state.state !== 'running') {
                this._tickId = 0;
                return GLib.SOURCE_REMOVE;
            }
            this._state.remainingSec = Math.max(0, this._state.remainingSec - 1);
            if (this._state.remainingSec <= 0) {
                this._tickId = 0;
                this._onFinished();
                return GLib.SOURCE_REMOVE;
            }
            this._push();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _onFinished() {
        this._state.state = 'finished';
        this._state.remainingSec = 0;
        this._push();
        try {
            global.display.get_sound_player().play_from_theme('complete', 'Timer finished', null);
        } catch {}
        this._stopDismiss();
        this._dismissId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, FINISH_DISMISS_SEC, () => {
            this._dismissId = 0;
            this.dismiss();
            return GLib.SOURCE_REMOVE;
        });
    }

    _push() {
        if (!this._queue || !this._state)
            return;
        this._queue.push({
            id: ACTIVITY_ID,
            source: SOURCE,
            priority: Priority.TIMER ?? 15,
            view: VIEW,
            data: {...this._state},
            timeoutMs: 0,
            sticky: true,
        });
    }

    _stopTick() {
        if (this._tickId) {
            GLib.source_remove(this._tickId);
            this._tickId = 0;
        }
    }

    _stopDismiss() {
        if (this._dismissId) {
            GLib.source_remove(this._dismissId);
            this._dismissId = 0;
        }
    }

    _clearTimers() {
        this._stopTick();
        this._stopDismiss();
    }

    destroy() {
        this._clearTimers();
        this._state = null;
        this._queue?.remove(ACTIVITY_ID);
        this._queue = null;
    }
}
