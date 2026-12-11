import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {label} from './widgets.js';
import {VERTICAL} from '../../../core/compat.js';

export const AI_BACKENDS = [
    ['cli', 'Auto CLI'],
    ['web', 'Web Popout'],
    ['api', 'API Key'],
];

// Ask Gemini / ChatGPT / a local model from inside the island. Pure UI: questions go out
// through actions, answers come back through setReply().
// actions: {askAi(prompt, backend), cancelAi(), openAiWeb(service), setAiBackend(id), copyText(text)}
export class AiTab {
    constructor(actions) {
        this._actions = actions;
        this._backend = 'cli';
        this._reply = '';

        this.actor = new St.BoxLayout({style_class: 'di-dash-ai', ...VERTICAL, x_expand: true, y_expand: true});

        const head = new St.BoxLayout({style_class: 'di-dash-notif-head'});
        this._backendButtons = {};
        for (const [id, title] of AI_BACKENDS) {
            const b = new St.Button({style_class: 'di-dash-ai-backend', label: title, can_focus: false});
            b.connect('clicked', () => this._actions.setAiBackend(id));
            this._backendButtons[id] = b;
            head.add_child(b);
        }
        head.add_child(new St.Widget({x_expand: true}));
        this._status = label('', 'di-dash-ai-status', {y_align: Clutter.ActorAlign.CENTER});
        head.add_child(this._status);
        this.actor.add_child(head);

        this._webBox = new St.BoxLayout({style_class: 'di-dash-ai-web', x_align: Clutter.ActorAlign.CENTER, y_expand: true});
        for (const [svc, title] of [['gemini', 'Open Gemini'], ['chatgpt', 'Open ChatGPT']]) {
            const b = new St.Button({style_class: 'di-dash-button di-dash-ai-open', label: title, y_align: Clutter.ActorAlign.CENTER});
            b.connect('clicked', () => this._actions.openAiWeb(svc));
            this._webBox.add_child(b);
        }
        this.actor.add_child(this._webBox);

        this._chat = new St.BoxLayout({...VERTICAL, x_expand: true, y_expand: true});
        const scroll = new St.ScrollView({
            style_class: 'di-dash-scroll di-dash-ai-reply-scroll',
            x_expand: true,
            y_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
        });
        this._replyLabel = label('', 'di-dash-ai-reply', {x_expand: true, y_align: Clutter.ActorAlign.START});
        this._replyLabel.clutter_text.line_wrap = true;
        this._replyLabel.clutter_text.selectable = true;
        const replyBox = new St.BoxLayout({...VERTICAL, x_expand: true});
        replyBox.add_child(this._replyLabel);
        scroll.add_child(replyBox);
        this._chat.add_child(scroll);

        const row = new St.BoxLayout({style_class: 'di-dash-ai-row', x_expand: true});
        this.entry = new St.Entry({
            style_class: 'di-dash-ai-entry',
            hint_text: 'Ask anything…',
            can_focus: true,
            x_expand: true,
        });
        this.entry.clutter_text.connect('activate', () => this._send());
        this._sendButton = new St.Button({style_class: 'di-dash-button', label: 'Ask'});
        this._sendButton.connect('clicked', () => this._send());
        this._copyButton = new St.Button({style_class: 'di-dash-button', label: 'Copy', reactive: false});
        this._copyButton.connect('clicked', () => this._reply && this._actions.copyText(this._reply));
        row.add_child(this.entry);
        row.add_child(this._sendButton);
        row.add_child(this._copyButton);
        this._chat.add_child(row);
        this.actor.add_child(this._chat);
        this.setBackend('cli', '');
    }

    // hint: what the chosen backend will use ("gemini CLI", "no CLI found", ...).
    setBackend(id, hint) {
        this._backend = id;
        for (const [bid, b] of Object.entries(this._backendButtons)) {
            if (bid === id)
                b.add_style_pseudo_class('checked');
            else
                b.remove_style_pseudo_class('checked');
        }
        this._webBox.visible = id === 'web';
        this._chat.visible = id !== 'web';
        this._status.text = hint ?? '';
    }

    _send() {
        const prompt = this.entry.text.trim();
        if (!prompt || this._backend === 'web')
            return;
        this.setBusy(true);
        this._actions.askAi(prompt, this._backend);
    }

    setBusy(busy) {
        this._sendButton.label = busy ? '…' : 'Ask';
        this._sendButton.reactive = !busy;
        if (busy) {
            this._replyLabel.text = 'Thinking…';
            this._replyLabel.add_style_pseudo_class('pending');
        }
    }

    setReply(error, text) {
        this.setBusy(false);
        this._replyLabel.remove_style_pseudo_class('pending');
        this._reply = error ? '' : (text ?? '');
        this._replyLabel.text = error ? `⚠ ${error}` : (this._reply || '(empty reply)');
        this._copyButton.reactive = this._reply !== '';
    }

    focus() {
        if (this._backend !== 'web')
            this.entry.grab_key_focus();
    }
}
