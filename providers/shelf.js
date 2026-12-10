import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {BUS_NAME} from './tasks.js';
import {normalizeUri} from '../core/uris.js';

export const SHELF_OBJECT_PATH = '/io/github/snehangshu2002/DynamicIsland/Shelf';
const IFACE_NAME = `${BUS_NAME}.Shelf`;
// The helper's GApplication id; extension.js matches the helper window on it.
export const HELPER_APP_ID = 'io.github.snehangshu2002.DynamicIsland.ShelfHelper';

const IFACE_XML = `<node>
  <interface name="${IFACE_NAME}">
    <method name="AddUris">
      <arg type="as" name="uris" direction="in"/>
      <arg type="u" name="added" direction="out"/>
    </method>
    <method name="GetUris">
      <arg type="as" name="uris" direction="out"/>
    </method>
    <method name="GetOverlayLayout">
      <arg type="s" name="layout" direction="out"/>
    </method>
    <method name="SetDragHover">
      <arg type="b" name="hover" direction="in"/>
    </method>
    <method name="SetDragging">
      <arg type="b" name="dragging" direction="in"/>
    </method>
    <signal name="Changed"/>
    <signal name="LayoutChanged"/>
  </interface>
</node>`;

// Any session client can call AddUris, so bound what one call can make us do. Only schemes
// a user would actually drop on a shelf; anything else (javascript:, data:, ...) is refused.
const MAX_URIS_PER_CALL = 64;
const ALLOWED_SCHEMES = ['file', 'http', 'https'];

function acceptableUri(raw) {
    const uri = normalizeUri(raw);
    if (!uri)
        return null;
    const scheme = GLib.uri_parse_scheme(uri)?.toLowerCase();
    return ALLOWED_SCHEMES.includes(scheme) ? uri : null;
}

// Session D-Bus service for the File Drop Shelf, plus the lifecycle of the GTK4 helper
// (tools/shelf-dnd.js) that does real Wayland drag-and-drop: GNOME Shell's ui/dnd.js only
// sees Shell actors, never a text/uri-list drag from Nautilus or a browser.
// No UI here: the item list lives in the view and is reached through `store` callbacks.
//
// The bus name itself is owned by TasksProvider; we only export an object on the same
// connection, so it is reachable as BUS_NAME or org.gnome.Shell alike.
export class ShelfProvider {
    // store: {addUris(uris) -> number added, getUris() -> string[], onUrisAdded?(added, uris),
    //         getOverlayLayout?() -> object, onDragHover?(hover)}
    // onHelperChanged(running): called when the helper starts or exits.
    constructor(extensionPath, store, onHelperChanged = () => {}) {
        this._toolPath = GLib.build_filenamev([extensionPath, 'tools', 'shelf-dnd.js']);
        this._store = store;
        this._onHelperChanged = onHelperChanged;
        this._helper = null;
        this._helperMode = null;
        this._dragging = false;
        this._pendingClose = false;
        this._helperCancellable = null;
        this._pickers = new Set();

        this._dbusImpl = Gio.DBusExportedObject.wrapJSObject(IFACE_XML, this);
        this._dbusImpl.export(Gio.DBus.session, SHELF_OBJECT_PATH);
    }

    // D-Bus methods (names must match the XML).
    AddUris(uris) {
        if (!Array.isArray(uris))
            return 0;
        const clean = uris.slice(0, MAX_URIS_PER_CALL).map(acceptableUri).filter(Boolean);
        if (!clean.length)
            return 0;
        const added = this._store?.addUris(clean) ?? 0;
        if (added > 0)
            this._store?.onUrisAdded?.(added, clean);
        return added;
    }

    GetUris() {
        return this._store?.getUris() ?? [];
    }

    GetOverlayLayout() {
        const layout = this._store?.getOverlayLayout?.() ?? null;
        return JSON.stringify(layout ?? {visible: false, x: 0, y: 0, width: 0, height: 0, rows: []});
    }

    SetDragHover(hover) {
        this._store?.onDragHover?.(Boolean(hover));
    }

    SetDragging(dragging) {
        const next = Boolean(dragging);
        if (this._dragging === next)
            return;
        this._dragging = next;
        this._store?.onDraggingChanged?.(next);
        if (!next && this._pendingClose) {
            this._pendingClose = false;
            this.closeDropHelper();
        }
    }

    // The view calls this (through extension.js) whenever its list changes, so the helper's
    // drag-out chips stay current without polling.
    notifyChanged() {
        this._dbusImpl?.emit_signal('Changed', null);
    }

    notifyLayoutChanged() {
        this._dbusImpl?.emit_signal('LayoutChanged', null);
    }

    get helperRunning() {
        return Boolean(this._helper);
    }

    get helperMode() {
        return this._helperMode;
    }

    get dragging() {
        return this._dragging;
    }

    get helperPid() {
        const id = this._helper?.get_identifier();
        return id ? Number(id) : 0;
    }

    isDropHelperOpen() {
        return Boolean(this._helper);
    }

    toggleHelper() {
        if (this._helper)
            this.stopHelper();
        else
            this.startHelper();
    }

    startHelper() {
        return this.openDropHelper({mode: 'drop'});
    }

    openNotchDropHelper() {
        return this.openDropHelper({mode: 'notch'});
    }

    openDropHelper({mode = 'drop'} = {}) {
        if (!this._dbusImpl)
            return false;
        const resolvedMode = mode === 'notch' ? 'notch' : 'drop';
        if (this._helper) {
            if (this._helperMode === resolvedMode)
                return true;
            this.stopHelper();
        }
        const extraArgs = resolvedMode === 'notch' ? ['--notch-drop'] : ['--drag-overlay'];
        const proc = this._spawn(extraArgs);
        if (!proc)
            return false;
        this._helper = proc;
        this._helperMode = resolvedMode;
        this._helperCancellable = new Gio.Cancellable();
        proc.wait_async(this._helperCancellable, (p, res) => {
            try {
                p.wait_finish(res);
            } catch {
                // Cancelled on disable; nothing to report.
                return;
            }
            if (this._helper !== p)
                return;
            const wasDragging = this._dragging;
            this._helper = null;
            this._helperMode = null;
            this._dragging = false;
            this._pendingClose = false;
            this._helperCancellable = null;
            if (wasDragging)
                this._store?.onDraggingChanged?.(false);
            this._onHelperChanged?.(false);
        });
        this._onHelperChanged?.(true);
        return true;
    }

    closeDropHelper() {
        this.stopHelper();
    }

    stopHelper({force = false} = {}) {
        const proc = this._helper;
        if (!proc)
            return;
        if (!force && this._dragging) {
            this._pendingClose = true;
            return;
        }
        this._helper = null;
        this._helperMode = null;
        this._dragging = false;
        this._pendingClose = false;
        this._helperCancellable?.cancel();
        this._helperCancellable = null;
        proc.force_exit();
        this._onHelperChanged?.(false);
    }

    // One-shot native file chooser; the helper sends the chosen files back over AddUris.
    pickFiles() {
        if (!this._dbusImpl || this._pickers.size > 0)
            return;
        const proc = this._spawn(['--pick']);
        if (!proc)
            return;
        this._pickers.add(proc);
        proc.wait_async(null, () => this._pickers.delete(proc));
    }

    _spawn(extraArgs) {
        // Run through gjs rather than the file's exec bit: packed zips may drop it.
        const gjs = GLib.find_program_in_path('gjs');
        if (!gjs) {
            console.warn('dynamic-island: gjs not found; shelf drop mode unavailable');
            return null;
        }
        try {
            return Gio.Subprocess.new([gjs, '-m', this._toolPath, ...extraArgs], Gio.SubprocessFlags.NONE);
        } catch (e) {
            console.warn(`dynamic-island: could not start shelf helper: ${e.message}`);
            return null;
        }
    }

    destroy() {
        this._onHelperChanged = null;
        this.stopHelper({force: true});
        for (const p of this._pickers)
            p.force_exit();
        this._pickers.clear();
        this._dbusImpl?.unexport();
        this._dbusImpl = null;
        this._store = null;
    }
}
