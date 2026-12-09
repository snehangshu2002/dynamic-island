import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Priority} from '../core/activityQueue.js';

const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const PLAYERCTLD = `${MPRIS_PREFIX}playerctld`;
const MPRIS_PATH = '/org/mpris/MediaPlayer2';
const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const ROOT_IFACE = 'org.mpris.MediaPlayer2';
const ACTIVITY_ID = 'media';
const PAUSED_GRACE_MS = 10000;

// Watches MPRIS players on the session bus and pushes one 'media' activity for the
// player the island should show. No UI here: views call the control methods below.
export class MprisProvider {
    constructor(queue) {
        this._queue = queue;
        this._players = new Map(); // busName -> {proxy, identity, lastPlayed, signalId}
        this._preferred = null;
        this._graceId = 0;
        this._graceExpired = false;
        this._graceBus = null;
        this._cancellable = new Gio.Cancellable();
        this._bus = Gio.DBus.session;

        this._nameOwnerId = this._bus.signal_subscribe(
            'org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged',
            '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE,
            (_c, _s, _p, _i, _sig, params) => {
                const [name, oldOwner, newOwner] = params.deep_unpack();
                if (!name.startsWith(MPRIS_PREFIX))
                    return;
                if (oldOwner)
                    this._removePlayer(name);
                if (newOwner)
                    this._addPlayer(name);
            });

        this._bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
            'ListNames', null, new GLib.VariantType('(as)'), Gio.DBusCallFlags.NONE, -1,
            this._cancellable, (bus, res) => {
                let names;
                try {
                    [names] = bus.call_finish(res).deep_unpack();
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        logError(e, 'dynamic-island: ListNames failed');
                    return;
                }
                names.filter(n => n.startsWith(MPRIS_PREFIX)).forEach(n => this._addPlayer(n));
            });
    }

    get players() {
        return [...this._players.keys()];
    }

    _addPlayer(busName) {
        // playerctld only mirrors whichever real player is active: showing it would list that
        // player twice, and with no player behind it the island would hold an empty media pill.
        if (this._players.has(busName) || busName === PLAYERCTLD)
            return;
        const entry = {proxy: null, identity: null, lastPlayed: 0, signalId: 0};
        this._players.set(busName, entry);

        Gio.DBusProxy.new_for_bus(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, null,
            busName, MPRIS_PATH, PLAYER_IFACE, this._cancellable, (_o, res) => {
                let proxy;
                try {
                    proxy = Gio.DBusProxy.new_for_bus_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        logError(e, `dynamic-island: proxy for ${busName} failed`);
                    return;
                }
                // The player may have vanished while the proxy was being built.
                if (this._players.get(busName) !== entry)
                    return;
                entry.proxy = proxy;
                entry.signalId = proxy.connect('g-properties-changed', () => this._onChanged(busName));
                this._fetchIdentity(busName, entry);
                this._onChanged(busName);
            });
    }

    _fetchIdentity(busName, entry) {
        this._bus.call(busName, MPRIS_PATH, 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', [ROOT_IFACE, 'Identity']), new GLib.VariantType('(v)'),
            Gio.DBusCallFlags.NONE, -1, this._cancellable, (bus, res) => {
                try {
                    const [v] = bus.call_finish(res).deep_unpack();
                    entry.identity = v.deep_unpack();
                    this._update();
                } catch (e) {
                    // Identity is optional decoration; players without it still work.
                }
            });
    }

    _removePlayer(busName) {
        const entry = this._players.get(busName);
        if (!entry)
            return;
        if (entry.proxy && entry.signalId)
            entry.proxy.disconnect(entry.signalId);
        this._players.delete(busName);
        if (this._preferred === busName)
            this._preferred = null;
        if (this._graceBus === busName || this._players.size === 0) {
            this._cancelGrace();
            this._graceBus = null;
            this._graceExpired = false;
        }
        this._update();
    }

    _onChanged(busName) {
        const entry = this._players.get(busName);
        if (entry && this._status(entry) === 'Playing') {
            entry.lastPlayed = GLib.get_monotonic_time();
            // A player that starts playing takes over, like the panel's media widget does.
            this._preferred = null;
            this._graceExpired = false;
            this._cancelGrace();
        }
        this._update();
    }

    _cancelGrace() {
        if (this._graceId) {
            GLib.source_remove(this._graceId);
            this._graceId = 0;
        }
    }

    _startGrace(busName) {
        if (this._graceId && this._graceBus === busName)
            return;
        this._cancelGrace();
        this._graceBus = busName;
        this._graceExpired = false;
        this._graceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PAUSED_GRACE_MS, () => {
            this._graceId = 0;
            this._graceExpired = true;
            this._update();
            return GLib.SOURCE_REMOVE;
        });
    }

    _status(entry) {
        return entry.proxy?.get_cached_property('PlaybackStatus')?.unpack() ?? 'Stopped';
    }

    _pickPlayer() {
        if (this._preferred && this._players.get(this._preferred)?.proxy)
            return this._preferred;
        let best = null, bestScore = -1;
        for (const [name, entry] of this._players) {
            if (!entry.proxy || !entry.proxy.get_name_owner())
                continue;
            const playing = this._status(entry) === 'Playing';
            const score = (playing ? 1e15 : 0) + entry.lastPlayed;
            if (score > bestScore) {
                best = name;
                bestScore = score;
            }
        }
        return best;
    }

    _snapshot(busName) {
        const entry = this._players.get(busName);
        const p = entry.proxy;
        const meta = p.get_cached_property('Metadata')?.recursiveUnpack() ?? {};
        const bool = key => p.get_cached_property(key)?.unpack() ?? false;
        const artist = meta['xesam:artist'];
        return {
            busName,
            identity: entry.identity ?? busName.slice(MPRIS_PREFIX.length),
            status: this._status(entry),
            title: meta['xesam:title'] ?? '',
            artist: Array.isArray(artist) ? artist.join(', ') : (artist ?? ''),
            album: meta['xesam:album'] ?? '',
            artUrl: meta['mpris:artUrl'] ?? '',
            lengthUs: Number(meta['mpris:length'] ?? 0),
            trackId: meta['mpris:trackid'] ?? '',
            canPlay: bool('CanPlay'),
            canPause: bool('CanPause'),
            canGoNext: bool('CanGoNext'),
            canGoPrevious: bool('CanGoPrevious'),
            canSeek: bool('CanSeek'),
            playerCount: [...this._players.values()].filter(e => e.proxy).length,
        };
    }

    _update() {
        const busName = this._pickPlayer();
        if (!busName) {
            this._cancelGrace();
            this._graceBus = null;
            this._graceExpired = false;
            this._queue.remove(ACTIVITY_ID);
            return;
        }
        const entry = this._players.get(busName);
        const playing = this._status(entry) === 'Playing';
        if (playing) {
            this._cancelGrace();
            this._graceBus = null;
            this._graceExpired = false;
        } else {
            if (this._graceBus !== busName)
                this._graceExpired = false;
            if (this._graceExpired) {
                this._queue.remove(ACTIVITY_ID);
                return;
            }
            this._startGrace(busName);
        }
        this._queue.push({
            id: ACTIVITY_ID,
            source: 'mpris',
            priority: Priority.MEDIA,
            view: 'media',
            data: this._snapshot(busName),
            timeoutMs: 0,
            sticky: true,
        });
    }

    // Cycles the shown player; the choice holds until another player starts playing.
    nextPlayer() {
        const names = [...this._players.keys()].filter(n => this._players.get(n).proxy);
        if (names.length < 2)
            return;
        const cur = names.indexOf(this._pickPlayer());
        this._preferred = names[(cur + 1) % names.length];
        this._update();
    }

    _callPlayer(busName, method) {
        const entry = this._players.get(busName);
        entry?.proxy?.call(method, null, Gio.DBusCallFlags.NONE, -1, this._cancellable, (p, res) => {
            try {
                p.call_finish(res);
            } catch (e) {
                if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    logError(e, `dynamic-island: ${method} on ${busName} failed`);
            }
        });
    }

    playPause(busName) {
        this._callPlayer(busName, 'PlayPause');
    }

    next(busName) {
        this._callPlayer(busName, 'Next');
    }

    previous(busName) {
        this._callPlayer(busName, 'Previous');
    }

    setPosition(busName, trackId, positionUs) {
        if (!busName || !trackId || typeof trackId !== 'string' || !trackId.startsWith('/'))
            return;
        if (GLib.Variant.is_object_path && !GLib.Variant.is_object_path(trackId))
            return;
        if (!Number.isFinite(positionUs))
            return;
        const entry = this._players.get(busName);
        entry?.proxy?.call(
            'SetPosition',
            new GLib.Variant('(ox)', [trackId, Math.max(0, Math.round(positionUs))]),
            Gio.DBusCallFlags.NONE,
            -1,
            this._cancellable,
            (p, res) => {
                try {
                    p.call_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        logError(e, `dynamic-island: SetPosition on ${busName} failed`);
                }
            });
    }

    // Position isn't signalled by MPRIS, so views poll this while visible.
    getPosition(busName, callback) {
        this._bus.call(busName, MPRIS_PATH, 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', [PLAYER_IFACE, 'Position']), new GLib.VariantType('(v)'),
            Gio.DBusCallFlags.NONE, -1, this._cancellable, (bus, res) => {
                try {
                    const [v] = bus.call_finish(res).deep_unpack();
                    callback(Number(v.deep_unpack()));
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        callback(null);
                }
            });
    }

    destroy() {
        this._cancelGrace();
        this._cancellable.cancel();
        this._bus.signal_unsubscribe(this._nameOwnerId);
        for (const entry of this._players.values()) {
            if (entry.proxy && entry.signalId)
                entry.proxy.disconnect(entry.signalId);
        }
        this._players.clear();
        this._queue.remove(ACTIVITY_ID);
        this._queue = null;
    }
}
