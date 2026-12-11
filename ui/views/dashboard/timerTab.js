import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {TIMER_PRESETS, formatCountdown} from '../timerView.js';
import {label} from './widgets.js';
import {VERTICAL} from '../../../core/compat.js';

const EXTRA_PRESETS = [
    {label: '1m', sec: 60},
    {label: '10m', sec: 10 * 60},
];

// Timer & Pomodoro launcher and live controls inside the Dashboard's Timer tab.
export class TimerTab {
    constructor(actions) {
        this._actions = actions;
        this._customSec = 10 * 60;

        this.actor = new St.BoxLayout({
            style_class: 'di-dash-timer',
            ...VERTICAL,
            x_expand: true,
            y_expand: true,
        });

        // Current timer status card
        this._statusCard = new St.BoxLayout({
            style_class: 'di-dash-timer-card',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const statusInfo = new St.BoxLayout({...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._countdown = label('00:00', 'di-dash-timer-clock');
        this._stateLabel = label('Ready — pick a preset or custom duration', 'di-dash-dim');
        statusInfo.add_child(this._countdown);
        statusInfo.add_child(this._stateLabel);
        this._statusCard.add_child(statusInfo);

        this._controls = new St.BoxLayout({style_class: 'di-dash-timer-controls', y_align: Clutter.ActorAlign.CENTER, visible: false});
        this._pauseBtn = this._btn('Pause', () => this._actions.toggleTimerPause?.());
        this._addBtn = this._btn('+1m', () => this._actions.addTimerMinutes?.(1));
        this._resetBtn = this._btn('Reset', () => this._actions.resetTimer?.());
        this._controls.add_child(this._pauseBtn);
        this._controls.add_child(this._addBtn);
        this._controls.add_child(this._resetBtn);
        this._statusCard.add_child(this._controls);
        this.actor.add_child(this._statusCard);

        // Preset buttons
        this.actor.add_child(label('Presets', 'di-dash-timer-section'));
        const presets = new St.BoxLayout({style_class: 'di-dash-timer-presets', x_expand: true});
        for (const p of [...EXTRA_PRESETS, ...TIMER_PRESETS]) {
            const title = p.name ? `${p.label} ${p.name}` : p.label;
            const btn = this._btn(title, () => this._actions.startTimer?.(p.sec, p.name ?? p.label), 'di-dash-timer-preset');
            btn.x_expand = true;
            presets.add_child(btn);
        }
        this.actor.add_child(presets);

        // Custom duration picker
        this.actor.add_child(label('Custom timer', 'di-dash-timer-section'));
        const custom = new St.BoxLayout({style_class: 'di-dash-timer-custom', x_align: Clutter.ActorAlign.START});
        const minus5 = this._btn('-5m', () => this._adjustCustom(-300));
        const minus1 = this._btn('-1m', () => this._adjustCustom(-60));
        this._customLabel = label(formatCountdown(this._customSec), 'di-dash-timer-custom-val');
        const plus1 = this._btn('+1m', () => this._adjustCustom(60));
        const plus5 = this._btn('+5m', () => this._adjustCustom(300));
        const startCustom = this._btn('Start', () => this._actions.startTimer?.(this._customSec, 'Custom'), 'di-dash-button di-dash-timer-start');
        [minus5, minus1, this._customLabel, plus1, plus5, startCustom].forEach(c => custom.add_child(c));
        this.actor.add_child(custom);
    }

    _btn(text, onClick, styleClass = 'di-dash-button') {
        const b = new St.Button({style_class: styleClass, label: text, y_align: Clutter.ActorAlign.CENTER});
        b.connect('clicked', onClick);
        return b;
    }

    _adjustCustom(deltaSec) {
        this._customSec = Math.max(60, Math.min(3 * 3600, this._customSec + deltaSec));
        this._customLabel.text = formatCountdown(this._customSec);
    }

    update(data) {
        const active = Boolean(data && data.state !== undefined);
        this._controls.visible = active;
        if (!active) {
            this._countdown.text = '00:00';
            this._stateLabel.text = 'Ready — pick a preset or custom duration';
            return;
        }
        this._countdown.text = data.state === 'finished' ? 'Done!' : formatCountdown(data.remainingSec);
        const name = data.label ? `${data.label} · ` : '';
        if (data.state === 'finished')
            this._stateLabel.text = `${name}Completed`;
        else if (data.state === 'paused')
            this._stateLabel.text = `${name}Paused`;
        else
            this._stateLabel.text = `${name}Running`;
        this._pauseBtn.label = data.state === 'paused' ? 'Resume' : 'Pause';
        this._pauseBtn.visible = data.state !== 'finished';
        this._addBtn.visible = data.state !== 'finished';
    }
}
