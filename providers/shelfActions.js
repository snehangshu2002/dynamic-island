import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {pushAlert} from '../core/alerts.js';
import {isFileUri, splitUriLines} from '../core/uris.js';
import {IMAGE_TYPES, MAX_IMAGE_BYTES, savePastedImage} from './pastedImages.js';

// Checked against GSConnect v58 (service/plugins/share.js, nautilus-gsconnect.py) and GNOME
// Shell 46: devices live under the service's ObjectManager, each device path also exports
// org.gtk.Actions, and its 'shareFile' action takes (sb) = (uri or path, open-when-done).
const GSC_NAME = 'org.gnome.Shell.Extensions.GSConnect';
const GSC_PATH = '/org/gnome/Shell/Extensions/GSConnect';
const GSC_DEVICE_IFACE = 'org.gnome.Shell.Extensions.GSConnect.Device';

const URI_LIST = 'text/uri-list';
// What Nautilus puts on the clipboard for Copy/Cut: "copy\nfile:///...".
const GNOME_COPIED = 'x-special/gnome-copied-files';
const SOURCE = 'shelf';

function dbusCall(name, path, iface, method, params, replyType, cancellable, cb) {
    Gio.DBus.session.call(name, path, iface, method, params, replyType,
        Gio.DBusCallFlags.NO_AUTO_START, 10000, cancellable, (conn, res) => {
            try {
                cb(conn.call_finish(res), null);
            } catch (e) {
                cb(null, e);
            }
        });
}

function isCancelled(e) {
    return e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED);
}

// Shelf quick actions: clipboard in/out and Send to Phone. No actors here; results are shown
// through core/alerts.js. Clipboard goes through St.Clipboard (Mutter's own selection), so no
// wl-copy/wl-paste child is ever spawned or left holding the selection after disable.
export class ShelfActions {
    constructor(queue) {
        this._queue = queue;
        this._cancellable = new Gio.Cancellable();
        this._gsconnect = false;
        // Watching (not polling) keeps the Send to Phone button in step with the service.
        this._onGsconnectChanged = null;
        this._watchId = Gio.bus_watch_name(Gio.BusType.SESSION, GSC_NAME, Gio.BusNameWatcherFlags.NONE,
            () => this._setGsconnect(true), () => this._setGsconnect(false));
    }

    set onGsconnectChanged(fn) {
        this._onGsconnectChanged = fn;
        fn?.(this._gsconnect);
    }

    get canSendToPhone() {
        return this._gsconnect;
    }

    _setGsconnect(on) {
        this._gsconnect = on;
        this._onGsconnectChanged?.(on);
    }

    // Reads files from the clipboard: text/uri-list, then Nautilus' copied-files, then image
    // data (a copied screenshot, saved to a file first), then plain text holding paths or
    // URIs. cb(uris) is called once, possibly with [].
    paste(cb) {
        const clipboard = St.Clipboard.get_default();
        const types = clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD) ?? [];
        const done = uris => {
            if (this._cancellable && !this._cancellable.is_cancelled())
                cb(uris);
        };
        const readAs = (mime, strip) => clipboard.get_content(St.ClipboardType.CLIPBOARD, mime, (_c, bytes) => {
            let text = '';
            try {
                const data = bytes?.get_data?.() ?? bytes?.toArray?.();
                text = data ? new TextDecoder().decode(data) : '';
            } catch {}
            if (strip)
                text = text.replace(/^(copy|cut)\s*\n/, '');
            done(splitUriLines(text));
        });

        if (types.includes(URI_LIST))
            readAs(URI_LIST, false);
        else if (types.includes(GNOME_COPIED))
            readAs(GNOME_COPIED, true);
        else if (IMAGE_TYPES.some(t => types.includes(t)))
            this._pasteImage(clipboard, IMAGE_TYPES.find(t => types.includes(t)), done);
        else
            clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => done(splitUriLines(text ?? '')));
    }

    _pasteImage(clipboard, mime, done) {
        clipboard.get_content(St.ClipboardType.CLIPBOARD, mime, (_c, bytes) => {
            const size = bytes?.get_size?.() ?? 0;
            if (this._cancellable?.is_cancelled())
                return;
            // Too large gets its own alert; done([]) would add a misleading "no files" one.
            if (size > MAX_IMAGE_BYTES) {
                this._alert('image-x-generic-symbolic', 'Image too large', 'Over 32 MB', 'warn');
                return;
            }
            if (size === 0) {
                done([]);
                return;
            }
            // The clipboard owns these bytes only for this callback; the write is async.
            const copy = new GLib.Bytes(bytes.toArray());
            savePastedImage(copy, mime, this._cancellable, uri => done(uri ? [uri] : []));
        });
    }

    // File items go out as text/uri-list so a file manager pastes the files themselves; a
    // shelf holding only web links goes out as plain text, which is what a browser wants.
    copy(uris) {
        if (!uris?.length)
            return;
        const clipboard = St.Clipboard.get_default();
        if (uris.some(isFileUri)) {
            const body = `${uris.join('\r\n')}\r\n`;
            clipboard.set_content(St.ClipboardType.CLIPBOARD, URI_LIST, new GLib.Bytes(new TextEncoder().encode(body)));
        } else {
            clipboard.set_text(St.ClipboardType.CLIPBOARD, uris.join('\n'));
        }
        pushAlert(this._queue, SOURCE, {
            icon: 'edit-copy-symbolic',
            title: uris.length === 1 ? 'Copied' : `Copied ${uris.length} items`,
            tone: 'good',
        });
    }

    // Sends regular files to the first connected, paired phone. A successful reply means
    // GSConnect accepted the request; the transfer itself is GSConnect's to report.
    sendToPhone(uris) {
        const files = (uris ?? []).filter(isFileUri);
        if (!files.length) {
            this._alert('phone-symbolic', 'Nothing to send', 'Only local files can go to a phone', 'warn');
            return;
        }
        dbusCall(GSC_NAME, GSC_PATH, 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects', null,
            new GLib.VariantType('(a{oa{sa{sv}}})'), this._cancellable, (reply, err) => {
                if (isCancelled(err))
                    return;
                if (err) {
                    this._alert('phone-disconnected-symbolic', 'GSConnect not running', '', 'warn');
                    return;
                }
                const device = this._pickDevice(reply);
                if (!device) {
                    this._alert('phone-disconnected-symbolic', 'No phone connected', 'Pair one in GSConnect', 'warn');
                    return;
                }
                this._shareFiles(device, files);
            });
    }

    _pickDevice(reply) {
        const objects = reply.recursiveUnpack()[0];
        for (const [path, ifaces] of Object.entries(objects)) {
            const props = ifaces[GSC_DEVICE_IFACE];
            if (props?.Connected && props?.Paired)
                return {path, name: props.Name || 'phone'};
        }
        return null;
    }

    _shareFiles(device, files) {
        let pending = files.length;
        let failed = 0;
        for (const uri of files) {
            // Activate on the device's org.gtk.Actions directly: a fresh DBusActionGroup
            // reports every action disabled until it has fetched the list.
            const params = new GLib.Variant('(sava{sv})', [
                'shareFile', [new GLib.Variant('(sb)', [uri, false])], {},
            ]);
            dbusCall(GSC_NAME, device.path, 'org.gtk.Actions', 'Activate', params, null, this._cancellable,
                (_r, err) => {
                    if (isCancelled(err))
                        return;
                    if (err)
                        failed++;
                    if (--pending > 0)
                        return;
                    if (failed === files.length)
                        this._alert('phone-disconnected-symbolic', `Couldn't send to ${device.name}`, '', 'warn');
                    else
                        this._alert('phone-symbolic', `Sending to ${device.name}`,
                            files.length === 1 ? '1 file' : `${files.length - failed} files`, 'good');
                });
        }
    }

    _alert(icon, title, detail, tone) {
        pushAlert(this._queue, SOURCE, {icon, title, detail, tone});
    }

    destroy() {
        this._cancellable.cancel();
        this._cancellable = null;
        Gio.bus_unwatch_name(this._watchId);
        this._watchId = 0;
        this._onGsconnectChanged = null;
        this._queue = null;
    }
}
