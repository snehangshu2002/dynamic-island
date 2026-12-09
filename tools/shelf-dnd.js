#!/usr/bin/env -S gjs -m
// Drop / Drag Mode helper for the Dynamic Island File Drop Shelf.
//
// GNOME Shell's ui/dnd.js only handles drags between Shell actors; a text/uri-list drag from
// Nautilus, a browser or an editor goes to Wayland clients only. This small GTK4 window is such
// a client: files dropped on it are sent to the extension over session D-Bus, and the shelf's
// files are shown as chips that can be dragged out into any app.
//
//   shelf-dnd.js            drop/drag window (closes with Esc or the × button)
//   shelf-dnd.js --pick     native file chooser; chosen files go to the shelf, then exit
//   shelf-dnd.js --version  print the version and exit (used for syntax checks)
//
// It exits on its own when the extension goes away, so it can't outlive disable().

import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';
import System from 'system';

const VERSION = '1';
const APP_ID = 'io.github.snehangshu2002.DynamicIsland.ShelfHelper';
const BUS_NAME = 'io.github.snehangshu2002.DynamicIsland';
const OBJECT_PATH = '/io/github/snehangshu2002/DynamicIsland/Shelf';
const IFACE = `${BUS_NAME}.Shelf`;

const args = System.programArgs ?? ARGV;
if (args.includes('--version')) {
    print(`shelf-dnd ${VERSION}`);
    System.exit(0);
}
const PICK = args.includes('--pick');

const CSS = `
window.di-shelf-helper { background: transparent; }
.di-helper-card {
    background-color: rgba(10, 10, 10, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 22px;
    padding: 12px 14px;
    color: #fff;
}
.di-helper-card.di-helper-over { border-color: rgba(120, 180, 255, 0.9); background-color: rgba(20, 30, 50, 0.92); }
.di-helper-title { font-size: 13px; font-weight: 600; }
.di-helper-hint { font-size: 11px; color: rgba(255, 255, 255, 0.6); }
.di-helper-close { min-width: 22px; min-height: 22px; padding: 0; border-radius: 11px; background: rgba(255,255,255,0.08); color: #fff; }
.di-helper-chip {
    background-color: rgba(255, 255, 255, 0.10);
    border-radius: 12px;
    padding: 4px 10px;
    font-size: 11px;
}
.di-helper-chip:hover { background-color: rgba(255, 255, 255, 0.2); }
.di-helper-chip-all { background-color: rgba(120, 180, 255, 0.25); }
`;

function callShelf(method, params, cb) {
    Gio.DBus.session.call(BUS_NAME, OBJECT_PATH, IFACE, method, params, null,
        Gio.DBusCallFlags.NO_AUTO_START, 5000, null, (conn, res) => {
            try {
                cb?.(conn.call_finish(res));
            } catch (e) {
                // Never print URIs; the method name is enough to debug with.
                printerr(`shelf-dnd: ${method} failed: ${e.message}`);
                cb?.(null);
            }
        });
}

function sendUris(uris, done) {
    const clean = uris.filter(u => typeof u === 'string' && u.length > 0);
    if (!clean.length) {
        done?.();
        return;
    }
    callShelf('AddUris', new GLib.Variant('(as)', [clean]), () => done?.());
}

function urisFromValue(value) {
    if (value instanceof Gdk.FileList)
        return value.get_files().map(f => f.get_uri());
    if (typeof value === 'string') {
        return value.split(/\r?\n/).map(s => s.trim())
            .filter(s => s && !s.startsWith('#'))
            .map(s => (s.startsWith('/') ? Gio.File.new_for_path(s).get_uri() : s));
    }
    return [];
}

function basename(uri) {
    try {
        const file = Gio.File.new_for_uri(uri);
        return file.get_basename() || uri;
    } catch {
        return uri;
    }
}

function fileListProvider(uris) {
    const files = uris.map(u => Gio.File.new_for_uri(u));
    // GDK serialises a FileList to text/uri-list (and the GNOME copied-files type) itself.
    return Gdk.ContentProvider.new_for_value(Gdk.FileList.new_from_array(files));
}

const ShelfHelper = GObject.registerClass(
class ShelfHelper extends Gtk.Application {
    _init() {
        super._init({application_id: PICK ? `${APP_ID}.Pick` : APP_ID,
            flags: Gio.ApplicationFlags.NON_UNIQUE});
        this._uris = [];
        this._signalId = 0;
        this._watchId = 0;
    }

    vfunc_startup() {
        super.vfunc_startup();
        const provider = new Gtk.CssProvider();
        provider.load_from_string(CSS);
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

        // Quit if the extension (and so the shelf) disappears, e.g. on disable or lock.
        this._watchId = Gio.bus_watch_name(Gio.BusType.SESSION, BUS_NAME,
            Gio.BusNameWatcherFlags.NONE, null, () => this.quit());
    }

    vfunc_activate() {
        if (PICK)
            this._pick();
        else
            this._buildWindow();
    }

    vfunc_shutdown() {
        if (this._signalId)
            Gio.DBus.session.signal_unsubscribe(this._signalId);
        if (this._watchId)
            Gio.bus_unwatch_name(this._watchId);
        super.vfunc_shutdown();
    }

    _pick() {
        this.hold();
        const dialog = new Gtk.FileDialog({title: 'Add files to the Shelf', modal: true});
        dialog.open_multiple(null, null, (d, res) => {
            let uris = [];
            try {
                const list = d.open_multiple_finish(res);
                for (let i = 0; i < list.get_n_items(); i++)
                    uris.push(list.get_item(i).get_uri());
            } catch {
                uris = []; // Dismissed.
            }
            sendUris(uris, () => this.release());
        });
    }

    _buildWindow() {
        const win = new Gtk.ApplicationWindow({
            application: this,
            title: 'Shelf Drop',
            decorated: false,
            resizable: false,
            default_width: 420,
            default_height: 140,
        });
        win.add_css_class('di-shelf-helper');

        this._card = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 8});
        this._card.add_css_class('di-helper-card');

        const head = new Gtk.Box({spacing: 8});
        const titles = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, hexpand: true});
        const title = new Gtk.Label({label: 'Drop files here', xalign: 0});
        title.add_css_class('di-helper-title');
        this._hint = new Gtk.Label({label: 'Drag chips out to share them', xalign: 0});
        this._hint.add_css_class('di-helper-hint');
        titles.append(title);
        titles.append(this._hint);
        const close = new Gtk.Button({label: '×', valign: Gtk.Align.START});
        close.add_css_class('di-helper-close');
        close.connect('clicked', () => win.close());
        head.append(titles);
        head.append(close);

        this._chips = new Gtk.FlowBox({
            selection_mode: Gtk.SelectionMode.NONE,
            max_children_per_line: 4,
            column_spacing: 6,
            row_spacing: 6,
        });
        const scroll = new Gtk.ScrolledWindow({
            child: this._chips,
            hscrollbar_policy: Gtk.PolicyType.NEVER,
            min_content_height: 34,
            max_content_height: 120,
            propagate_natural_height: true,
        });

        this._card.append(head);
        this._card.append(scroll);
        win.set_child(this._card);

        const drop = Gtk.DropTarget.new(GObject.TYPE_NONE, Gdk.DragAction.COPY);
        drop.set_gtypes([Gdk.FileList.$gtype, GObject.TYPE_STRING]);
        drop.connect('enter', () => {
            this._card.add_css_class('di-helper-over');
            return Gdk.DragAction.COPY;
        });
        drop.connect('leave', () => this._card.remove_css_class('di-helper-over'));
        drop.connect('drop', (_t, value) => {
            this._card.remove_css_class('di-helper-over');
            const uris = urisFromValue(value);
            sendUris(uris);
            return uris.length > 0;
        });
        win.add_controller(drop);

        const keys = new Gtk.EventControllerKey();
        keys.connect('key-pressed', (_c, keyval) => {
            if (keyval === Gdk.KEY_Escape) {
                win.close();
                return true;
            }
            return false;
        });
        win.add_controller(keys);

        this._signalId = Gio.DBus.session.signal_subscribe(null, IFACE, 'Changed', OBJECT_PATH,
            null, Gio.DBusSignalFlags.NONE, () => this._refresh());
        this._refresh();
        win.present();
    }

    _refresh() {
        callShelf('GetUris', null, reply => {
            this._uris = reply ? reply.deepUnpack()[0] : [];
            this._rebuildChips();
        });
    }

    _rebuildChips() {
        let child;
        while ((child = this._chips.get_first_child()))
            this._chips.remove(child);
        const files = this._uris.filter(u => u.startsWith('file://'));
        this._hint.label = files.length
            ? 'Drag chips out to share them'
            : 'Shelf is empty — drop files to hold them';
        if (files.length > 1)
            this._chips.append(this._chip(`All ${files.length} files`, files, true));
        for (const uri of files)
            this._chips.append(this._chip(basename(uri), [uri], false));
    }

    _chip(text, uris, all) {
        const label = new Gtk.Label({label: text, ellipsize: Pango.EllipsizeMode.MIDDLE, max_width_chars: 18});
        label.add_css_class('di-helper-chip');
        if (all)
            label.add_css_class('di-helper-chip-all');
        const source = new Gtk.DragSource({actions: Gdk.DragAction.COPY});
        source.connect('prepare', () => fileListProvider(uris));
        label.add_controller(source);
        return label;
    }
});

const app = new ShelfHelper();
System.exit(app.run([System.programInvocationName]));
