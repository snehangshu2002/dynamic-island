import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {VERTICAL} from '../../core/compat.js';

const FALLBACK_ICON = 'dialog-information-symbolic';

/**
 * Notification banner peek view. Shows an incoming notification briefly in the
 * island with click-to-activate and dismiss controls. Never logs notification contents.
 * actions: {activate(id), dismiss()}
 */
export class NotifBannerView {
    constructor(actions = {}) {
        this.autoExpand = true;
        this.expandedSize = [360, 74];
        this.compactSize = [120, 32];
        this.compactActor = null;

        this._actions = actions;
        this._id = null;

        this.actor = new St.BoxLayout({
            style_class: 'di-notif-banner',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._mainBtn = new St.Button({
            style_class: 'di-notif-banner-main',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._mainBtn.connect('clicked', () => {
            if (this._id !== null)
                this._actions?.activate?.(this._id);
            this._actions?.dismiss?.();
        });

        const content = new St.BoxLayout({
            style_class: 'di-notif-banner-content',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._icon = new St.Icon({
            style_class: 'di-notif-banner-icon',
            icon_size: 28,
            icon_name: FALLBACK_ICON,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const text = new St.BoxLayout({
            style_class: 'di-notif-banner-text',
            ...VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._app = new St.Label({style_class: 'di-notif-banner-app'});
        this._app.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        this._title = new St.Label({style_class: 'di-notif-banner-title'});
        this._title.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        this._body = new St.Label({style_class: 'di-notif-banner-body'});
        this._body.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        text.add_child(this._app);
        text.add_child(this._title);
        text.add_child(this._body);

        content.add_child(this._icon);
        content.add_child(text);
        this._mainBtn.set_child(content);

        this._closeBtn = new St.Button({
            style_class: 'di-notif-banner-close',
            y_align: Clutter.ActorAlign.START,
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 14}),
        });
        this._closeBtn.connect('clicked', () => this._actions?.dismiss?.());

        this.actor.add_child(this._mainBtn);
        this.actor.add_child(this._closeBtn);
    }

    update(data) {
        this._id = data?.id ?? null;
        if (data?.gicon)
            this._icon.gicon = data.gicon;
        else
            this._icon.icon_name = FALLBACK_ICON;

        const app = (data?.app ?? '').trim();
        const title = (data?.title ?? '').trim();
        this._app.text = app;
        this._app.visible = Boolean(app) && app.toLowerCase() !== title.toLowerCase();
        this._title.text = data?.title ?? '';
        this._body.text = data?.body ?? '';
        this._body.visible = Boolean(data?.body);
    }

    setExpanded(_expanded) {
    }

    setActive(_active) {
    }

    destroy() {
        this._id = null;
        this._actions = null;
        this.actor.destroy();
    }
}
