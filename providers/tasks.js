import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Priority} from '../core/activityQueue.js';

export const BUS_NAME = 'io.github.snehangshu2002.DynamicIsland';
export const OBJECT_PATH = '/io/github/snehangshu2002/DynamicIsland/Tasks';
const IFACE_NAME = `${BUS_NAME}.Tasks`;

const IFACE_XML = `<node>
  <interface name="${IFACE_NAME}">
    <method name="Start">
      <arg type="s" name="id" direction="in"/>
      <arg type="s" name="command" direction="in"/>
    </method>
    <method name="Progress">
      <arg type="s" name="id" direction="in"/>
      <arg type="d" name="fraction" direction="in"/>
    </method>
    <method name="Finish">
      <arg type="s" name="id" direction="in"/>
      <arg type="i" name="exitCode" direction="in"/>
      <arg type="d" name="durationSec" direction="in"/>
    </method>
  </interface>
</node>`;

// Any session client can call us, so keep what a caller can make us hold small.
const MAX_TASKS = 16;
const MAX_ID_LEN = 64;
const MAX_COMMAND_LEN = 200;
const SUCCESS_SHOW_MS = 4000;
const FAILURE_SHOW_MS = 8000;
// A client's delayed Start can land after its Finish; ignore Starts for ids finished this recently.
const FINISHED_MEMORY_US = 60 * GLib.USEC_PER_SEC;
const MAX_FINISHED_MEMORY = 64;

// Session D-Bus service for terminal task events. No UI. Exit code and duration only:
// command output is never read. Clients call Start only once a command has run for the
// threshold (so short commands cost no D-Bus traffic) and the task shows at once; Finish is
// only flashed if the reported duration reaches `task-threshold-sec`.
export class TasksProvider {
    constructor(queue, settings) {
        this._queue = queue;
        this._settings = settings;
        this._tasks = new Map(); // id -> {command, startedUs, progress}
        this._finished = new Map(); // id -> monotonic time of Finish

        this._dbusImpl = Gio.DBusExportedObject.wrapJSObject(IFACE_XML, this);
        this._dbusImpl.export(Gio.DBus.session, OBJECT_PATH);
        this._nameId = Gio.bus_own_name_on_connection(Gio.DBus.session, BUS_NAME,
            Gio.BusNameOwnerFlags.NONE, null, () => {
                console.warn(`dynamic-island: could not own ${BUS_NAME}; task alerts still work via org.gnome.Shell`);
            });
    }

    get _thresholdUs() {
        return this._settings.get_int('task-threshold-sec') * GLib.USEC_PER_SEC;
    }

    _activityId(id) {
        return `task:${id}`;
    }

    _validId(id) {
        return typeof id === 'string' && id.length > 0 && id.length <= MAX_ID_LEN;
    }

    // D-Bus methods (names must match the XML).
    Start(id, command) {
        if (!this._validId(id) || this._recentlyFinished(id))
            return;
        this._dropTask(id);
        if (this._tasks.size >= MAX_TASKS)
            return;

        const task = {
            command: String(command).slice(0, MAX_COMMAND_LEN),
            startedUs: GLib.get_monotonic_time(),
            progress: null,
        };
        this._tasks.set(id, task);
        this._pushRunning(id, task);
    }

    _recentlyFinished(id) {
        const now = GLib.get_monotonic_time();
        for (const [fid, at] of this._finished) {
            if (now - at > FINISHED_MEMORY_US)
                this._finished.delete(fid);
        }
        return this._finished.has(id);
    }

    Progress(id, fraction) {
        const task = this._tasks.get(id);
        if (!task || !Number.isFinite(fraction))
            return;
        task.progress = Math.min(1, Math.max(0, fraction));
        this._pushRunning(id, task);
    }

    Finish(id, exitCode, durationSec) {
        const task = this._tasks.get(id);
        if (!task)
            return;
        this._dropTask(id);
        this._finished.set(id, GLib.get_monotonic_time());
        if (this._finished.size > MAX_FINISHED_MEMORY)
            this._finished.delete(this._finished.keys().next().value);

        // Prefer the caller's duration (it saw the real start); fall back to ours.
        const ourSec = (GLib.get_monotonic_time() - task.startedUs) / GLib.USEC_PER_SEC;
        const duration = Number.isFinite(durationSec) && durationSec >= 0 ? durationSec : ourSec;
        if (duration * GLib.USEC_PER_SEC < this._thresholdUs)
            return;

        const success = exitCode === 0;
        this._queue.push({
            id: this._activityId(id),
            source: 'tasks',
            priority: Priority.TASK_FINISHED,
            view: 'task',
            data: {
                id,
                command: task.command,
                state: success ? 'success' : 'failure',
                exitCode,
                durationSec: duration,
            },
            timeoutMs: success ? SUCCESS_SHOW_MS : FAILURE_SHOW_MS,
            sticky: false,
        });
    }

    _pushRunning(id, task) {
        this._queue.push({
            id: this._activityId(id),
            source: 'tasks',
            priority: Priority.TASK_RUNNING,
            view: 'task',
            data: {
                id,
                command: task.command,
                state: 'running',
                startedUs: task.startedUs,
                progress: task.progress,
            },
            timeoutMs: 0,
            sticky: true,
        });
    }

    _dropTask(id) {
        if (!this._tasks.delete(id))
            return;
        this._queue.remove(this._activityId(id));
    }

    destroy() {
        for (const id of [...this._tasks.keys()])
            this._dropTask(id);
        // Finished flashes are not in _tasks; clear any still on screen.
        for (const a of this._queue.all.filter(act => act.source === 'tasks'))
            this._queue.remove(a.id);
        this._finished.clear();
        Gio.bus_unown_name(this._nameId);
        this._dbusImpl.unexport();
        this._dbusImpl = null;
        this._queue = null;
        this._settings = null;
    }
}
