import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

const FALLBACK_ICON = 'text-x-generic-symbolic';

function fallbackName(uri) {
    try {
        const base = Gio.File.new_for_uri(uri).get_basename();
        if (base)
            return base;
    } catch {}
    const part = uri.split('/').pop() || uri;
    return GLib.uri_unescape_string(part, null) || part;
}

function iconButton(styleClass, iconName, accessibleName, onClick) {
    const btn = new St.Button({
        style_class: styleClass,
        y_align: Clutter.ActorAlign.CENTER,
        accessible_name: accessibleName,
        child: new St.Icon({icon_name: iconName, icon_size: 14}),
    });
    btn.connect('clicked', onClick);
    return btn;
}

// One row of the shelf: icon + name (click opens), copy and remove buttons.
// handlers: {copy(uri), remove(uri)}
export class ShelfItem {
    constructor(uri, handlers) {
        this.uri = uri;
        this._cancellable = new Gio.Cancellable();

        this.row = new St.BoxLayout({style_class: 'di-shelf-item', x_expand: true});
        this.main = new St.Button({style_class: 'di-shelf-item-main', x_expand: true});
        const content = new St.BoxLayout({style_class: 'di-shelf-item-content', x_expand: true});
        this._icon = new St.Icon({style_class: 'di-shelf-item-icon', icon_name: FALLBACK_ICON, icon_size: 20, y_align: Clutter.ActorAlign.CENTER});
        this._label = new St.Label({style_class: 'di-shelf-item-name', text: fallbackName(uri), x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._label.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        content.add_child(this._icon);
        content.add_child(this._label);
        this.main.set_child(content);
        this.main.connect('clicked', () => {
            try { Gio.AppInfo.launch_default_for_uri(uri, null); } catch (e) {
                console.warn(`dynamic-island: open shelf item failed: ${e.message}`);
            }
        });

        this.row.add_child(this.main);
        this.row.add_child(iconButton('di-shelf-item-btn', 'edit-copy-symbolic', 'Copy', () => handlers.copy(uri)));
        this.row.add_child(iconButton('di-shelf-item-close', 'window-close-symbolic', 'Remove', () => handlers.remove(uri)));
        this._queryFileInfo();
    }

    _queryFileInfo() {
        let file;
        try { file = Gio.File.new_for_uri(this.uri); } catch { return; }
        // Web links have no local info; skip them rather than wake gvfs over the network.
        if (!file.is_native())
            return;
        file.query_info_async('standard::icon,standard::display-name', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, this._cancellable, (f, res) => {
                let info;
                try {
                    info = f.query_info_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.debug(`dynamic-island: shelf info failed: ${e.message}`);
                    return;
                }
                if (!this._cancellable)
                    return;
                const gicon = info.get_icon();
                if (gicon)
                    this._icon.gicon = gicon;
                const displayName = info.get_display_name();
                if (displayName)
                    this._label.text = displayName;
            });
    }

    get name() {
        return this._label?.text ?? '';
    }

    setPassthrough(on) {
        if (this.main)
            this.main.reactive = !on;
    }

    // Cancels pending I/O; the row actor itself is destroyed by whoever owns the list.
    cancel() {
        this._cancellable?.cancel();
        this._cancellable = null;
    }
}
