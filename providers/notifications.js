import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {NotificationDestroyedReason} from 'resource:///org/gnome/shell/ui/messageTray.js';

const SETTINGS_SCHEMA = 'org.gnome.desktop.notifications';
const GSCONNECT_APP_ID = 'org.gnome.Shell.Extensions.GSConnect';

// Notification properties that change what the list shows. `acknowledged` flips whenever a
// banner is shown or seen and doesn't affect our items, so it is left out on purpose.
const WATCHED_PROPS = new Set(['title', 'body', 'use-body-markup', 'gicon', 'icon-name', 'datetime']);

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};

// Notifications with use-body-markup carry <b>/<i>/<u>/<a> and XML entities (freedesktop
// notification spec). The island shows plain text, so drop tags and decode entities.
function stripMarkup(text) {
    return text.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|apos);/g, (_m, e) => ENTITIES[e]);
}

// Mirrors the message tray's notifications as plain data for the dashboard. Source of truth
// is Main.messageTray (checked against GNOME Shell 46 ui/messageTray.js and ui/calendar.js,
// whose NotificationSection builds GNOME's own list the same way). No UI here and it never
// touches GNOME's banners. Notification text is never logged: it can hold OTPs or private
// messages.
//
// The first onUpdate arrives on the next idle after construction, so the consumer gets the
// initial state without having to call anything.
export class NotificationsProvider {
    constructor({onUpdate, onNewNotification = null}) {
        this._onUpdate = onUpdate;
        this._onNewNotification = onNewNotification;
        this._ready = false;
        this._tray = Main.messageTray;
        this._sources = new Map();   // source -> [signal ids]
        this._notifs = new Map();    // notification -> {ids, seq}
        this._byId = new Map();      // id -> notification
        this._ids = new WeakMap();   // notification -> id, stable for its lifetime
        this._nextId = 1;
        this._seq = 0;
        this._idleId = 0;

        this._settings = new Gio.Settings({schema_id: SETTINGS_SCHEMA});
        this._settingsId = this._settings.connect('changed::show-banners', () => this._schedule());

        this._traySignals = [
            this._tray.connect('source-added', (_t, source) => this._watchSource(source)),
            this._tray.connect('source-removed', (_t, source) => this._unwatchSource(source)),
        ];
        for (const source of this._tray.getSources())
            this._watchSource(source);
        this._ready = true;
        this._schedule();
    }

    _watchSource(source) {
        if (this._sources.has(source))
            return;
        this._sources.set(source, [
            source.connect('notification-added', (_s, n) => this._watchNotification(n)),
            source.connect('notification-removed', (_s, n) => this._unwatchNotification(n)),
            source.connect('notify::title', () => this._schedule()),
            source.connect('notify::icon', () => this._schedule()),
            source.connect('destroy', () => this._unwatchSource(source)),
        ]);
        for (const n of source.notifications)
            this._watchNotification(n);
    }

    _unwatchSource(source) {
        const ids = this._sources.get(source);
        if (!ids)
            return;
        ids.forEach(id => source.disconnect(id));
        this._sources.delete(source);
        // Source.destroy() destroys its notifications first; this covers a source that is
        // dropped without doing so.
        for (const [n, rec] of [...this._notifs])
            if (rec.source === source)
                this._unwatchNotification(n);
        this._schedule();
    }

    _watchNotification(n) {
        if (this._notifs.has(n))
            return;
        const source = n.source;
        const id = `n${this._nextId++}`;
        this._ids.set(n, id);
        this._byId.set(id, n);
        const rec = {source, seq: ++this._seq, ids: []};
        rec.ids.push(
            // Updates in place (same notification id) only change properties; GNOME re-sorts
            // on notify::datetime, which it sets one idle after any other change.
            n.connect('notify', (_o, pspec) => {
                if (!WATCHED_PROPS.has(pspec.name))
                    return;
                rec.seq = ++this._seq;
                this._schedule();
            }),
            n.connect('destroy', () => this._unwatchNotification(n)));
        this._notifs.set(n, rec);
        this._schedule();
        this._emitNewNotification(n, source);
    }

    _emitNewNotification(n, source) {
        if (!this._ready || !this._onNewNotification)
            return;
        if (!this._settings.get_boolean('show-banners'))
            return;
        if (source?._appId === GSCONNECT_APP_ID || source?.policy?.id === GSCONNECT_APP_ID)
            return;
        try {
            this._onNewNotification(this._formatItem(n, source));
        } catch (e) {
            // Message only: never the notification contents.
            console.warn(`dynamic-island: notification banner consumer failed: ${e.message}`);
        }
    }

    _formatItem(n, source) {
        const body = n.body ?? '';
        return {
            id: this._ids.get(n),
            app: source?.title ?? '',
            title: n.title ?? '',
            body: n.useBodyMarkup ? stripMarkup(body) : body,
            time: n.datetime?.to_unix() ?? 0,
            gicon: n.gicon ?? source?.icon ?? null,
        };
    }

    _unwatchNotification(n) {
        const rec = this._notifs.get(n);
        if (!rec)
            return;
        rec.ids.forEach(id => n.disconnect(id));
        this._notifs.delete(n);
        this._byId.delete(this._ids.get(n));
        this._schedule();
    }

    // Coalesce bursts (a source flushing many notifications, one update firing several
    // property notifies) into a single onUpdate per main-loop idle.
    _schedule() {
        if (this._idleId || !this._onUpdate)
            return;
        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idleId = 0;
            try {
                this._onUpdate(this.snapshot());
            } catch (e) {
                // Message only: never the notification contents.
                console.warn(`dynamic-island: notifications consumer failed: ${e.message}`);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    snapshot() {
        const recs = [...this._notifs].map(([n, rec]) => ({n, rec}));
        recs.sort((a, b) => (b.n.datetime?.to_unix() ?? 0) - (a.n.datetime?.to_unix() ?? 0) ||
            b.rec.seq - a.rec.seq);
        return {
            dnd: !this._settings.get_boolean('show-banners'),
            items: recs.map(({n, rec}) => this._formatItem(n, rec.source)),
        };
    }

    // Same as clicking it in GNOME's list: emits 'activated' and, unless resident, destroys it.
    activate(id) {
        this._byId.get(id)?.activate();
    }

    dismiss(id) {
        this._byId.get(id)?.destroy(NotificationDestroyedReason.DISMISSED);
    }

    // Like GNOME's "Clear": resident notifications (e.g. media or ongoing ones) stay.
    clearAll() {
        for (const n of [...this._notifs.keys()])
            if (!n.resident)
                n.destroy(NotificationDestroyedReason.DISMISSED);
    }

    setDnd(on) {
        this._settings.set_boolean('show-banners', !on);
    }

    destroy() {
        // First, so the unwatch calls below can't re-arm the debounce.
        this._onUpdate = null;
        this._onNewNotification = null;
        this._ready = false;
        if (this._idleId)
            GLib.source_remove(this._idleId);
        this._idleId = 0;
        this._settings.disconnect(this._settingsId);
        this._settings = null;
        this._traySignals.forEach(id => this._tray.disconnect(id));
        for (const n of [...this._notifs.keys()])
            this._unwatchNotification(n);
        for (const s of [...this._sources.keys()])
            this._unwatchSource(s);
        this._tray = null;
    }
}
