import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {VERTICAL} from '../../core/compat.js';

import {playMotion} from '../motions.js';

const COPIED_LINGER_MS = 1200;

// One-time code from the phone: tap the code to copy it. The clipboard is cleared after
// `clearAfterSec()` seconds, but only if it still holds this code. Never logs the code.
// actions: {dismiss(), clearAfterSec(), onCopied(code)}
export class OtpView {
    constructor(actions) {
        this.autoExpand = true;
        this.expandedSize = [320, 72];
        this.compactSize = [120, 32];
        this.compactActor = null;

        this._actions = actions;
        this._code = null;
        this._copiedCode = null;
        this._clearId = 0;
        this._lingerId = 0;
        this._clipboard = St.Clipboard.get_default();

        this.actor = new St.BoxLayout({style_class: 'di-otp', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const info = new St.BoxLayout({...VERTICAL, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._origin = new St.Label({style_class: 'di-otp-origin'});
        info.add_child(this._origin);

        this._copyButton = new St.Button({style_class: 'di-otp-copy', x_align: Clutter.ActorAlign.START});
        const copyBox = new St.BoxLayout({style_class: 'di-otp-copy-box'});
        this._codeLabel = new St.Label({style_class: 'di-otp-code', y_align: Clutter.ActorAlign.CENTER});
        this._copyIcon = new St.Icon({style_class: 'di-otp-copy-icon', icon_name: 'edit-copy-symbolic', icon_size: 16, y_align: Clutter.ActorAlign.CENTER});
        // Codes are at most 8 digits, and Pango's letter-spacing isn't counted in the
        // label's natural width, so ellipsizing would cut the last digit.
        this._codeLabel.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        copyBox.add_child(this._codeLabel);
        copyBox.add_child(this._copyIcon);
        this._copyButton.set_child(copyBox);
        this._copyButton.connect('clicked', () => this._copy());
        info.add_child(this._copyButton);
        this.actor.add_child(info);

        this._closeButton = new St.Button({
            style_class: 'di-otp-close',
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 14}),
            y_align: Clutter.ActorAlign.START,
        });
        this._closeButton.connect('clicked', () => this._actions.dismiss());
        this.actor.add_child(this._closeButton);
    }

    update(data) {
        if (data.code !== this._code) {
            this._code = data.code;
            this._codeLabel.text = data.code;
            this._setCopied(false);
            this._removeLinger();
            playMotion(this._codeLabel, 'bounce', {delay: 200});
        }
        this._origin.text = data.app ? `Code from ${data.app}` : 'Code from your phone';
    }

    setExpanded(_expanded) {
    }

    setActive(_active) {
    }

    _setCopied(copied) {
        this._copyIcon.icon_name = copied ? 'object-select-symbolic' : 'edit-copy-symbolic';
        if (copied)
            this.actor.add_style_pseudo_class('copied');
        else
            this.actor.remove_style_pseudo_class('copied');
    }

    _copy() {
        if (!this._code)
            return;
        this._clipboard.set_text(St.ClipboardType.CLIPBOARD, this._code);
        this._copiedCode = this._code;
        this._setCopied(true);
        this._actions.onCopied(this._code);

        // A new copy restarts the clear countdown.
        this._removeClear();
        const sec = this._actions.clearAfterSec();
        if (sec > 0) {
            this._clearId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, sec, () => {
                this._clearId = 0;
                this._clearIfUnchanged();
                return GLib.SOURCE_REMOVE;
            });
        }

        // Show the tick briefly, then give the island back.
        this._removeLinger();
        this._lingerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, COPIED_LINGER_MS, () => {
            this._lingerId = 0;
            this._actions.dismiss();
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearIfUnchanged() {
        const code = this._copiedCode;
        this._copiedCode = null;
        if (!code)
            return;
        // Only clear if the user hasn't copied something else since.
        this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
            if (text === code)
                this._clipboard.set_text(St.ClipboardType.CLIPBOARD, '');
        });
    }

    _removeClear() {
        if (this._clearId) {
            GLib.source_remove(this._clearId);
            this._clearId = 0;
        }
    }

    _removeLinger() {
        if (this._lingerId) {
            GLib.source_remove(this._lingerId);
            this._lingerId = 0;
        }
    }

    destroy() {
        this._removeLinger();
        // Disabling (e.g. on screen lock) must not leave a copied code behind: clear it now.
        if (this._clearId) {
            this._removeClear();
            this._clearIfUnchanged();
        }
        this._code = null;
        this.actor.destroy();
    }
}
