# Island dashboard — design and contracts (2026-12-09)

The user is moving everything off the top bar except GNOME's Quick Settings button
(Wi-Fi / sound / battery / power). The clock, the System Monitor extension's readouts and
the tray icons move into the island. Decided with the user:

- **Idle pill** (nothing else happening): time + CPU % + RAM %, e.g. `1:31 PM  ▮ 7%  ▤ 19%`.
- **Click the idle pill** → dashboard with three tabs: **Calendar**, **System**, **Notifications**,
  plus a row with the tray icons that used to sit on the right of the top bar.
- **System tab** is btop-style: CPU total + per-core + history, RAM, swap, disk, network
  up/down + history, uptime, load, top processes.
- **Notifications tab** is rebuilt inside the island (not GNOME's date-menu widget).
- Top bar: GNOME's clock (date menu) is hidden; other indicators in the right box move into
  the dashboard's tray row; only Quick Settings stays on the right.

Everything is checked against GNOME Shell 46 and follows CLAUDE.md conventions (no UI in
providers, no D-Bus in views, async I/O only, everything undone in destroy/disable, `di-`
CSS prefix, files under ~300 lines, comments explain why).

## Files and owners

| Area | Files | Built by |
|---|---|---|
| System monitor data | `providers/sysmon.js`, `tests/nested/t_sysmon.sh` | subagent A |
| Notification data | `providers/notifications.js`, `tests/nested/t_notifications.sh` | subagent B |
| Dashboard UI | `ui/views/dashboard/*.js`, dashboard rules appended to `stylesheet.css`, `tests/nested/t_dashboardview.sh` | subagent C |
| Integration | `extension.js`, `providers/dashboard.js`, `tweaks/topBar.js`, schema, prefs, `core/activityQueue.js`, CLAUDE.md, docs/progress.md | main session |

Nobody edits another area's files.

## Contract 1 — `providers/sysmon.js`

```js
export class SysmonProvider {
    constructor({onUpdate})   // onUpdate(snapshot) after every sample
    setDetail(on)             // true while the System tab is on screen
    destroy()                 // stops timers, cancels pending reads
}
```

- Samples every **2 s**. Basic mode reads only `/proc/stat` and `/proc/meminfo`.
  Detail mode additionally reads per-core lines, `/proc/net/dev`, `/proc/loadavg`,
  `/proc/uptime`, disk usage of `/` (`Gio.File.query_filesystem_info_async`) and the
  process table (`/proc/[pid]/stat` + `/proc/[pid]/comm`, top 6 by CPU).
- All reads async (`Gio.File.load_contents_async` with one `Gio.Cancellable`).
  A sample never starts while the previous one is still running.
- Snapshot (fields that need detail mode are `null` in basic mode):

```js
{
  cpu:   {percent: 0..100, cores: [0..100, ...] | null, history: [0..100, ...]},   // history: last 60 totals, oldest first
  mem:   {percent, usedBytes, totalBytes},             // used = MemTotal - MemAvailable
  swap:  {percent, usedBytes, totalBytes},             // percent 0 when no swap
  net:   {rxBytesPerSec, txBytesPerSec, rxHistory: [...], txHistory: [...]} | null,   // all non-loopback interfaces summed; history last 60
  disk:  {mount: '/', percent, usedBytes, totalBytes} | null,
  load:  [1min, 5min, 15min] | null,
  uptimeSec: number | null,
  procs: [{pid, name, cpuPercent, memBytes}] | null,   // top 6 by CPU, cpuPercent relative to one core (like top)
}
```

## Contract 2 — `providers/notifications.js`

```js
export class NotificationsProvider {
    constructor({onUpdate})   // onUpdate(snapshot) whenever the list or DND changes
    activate(id)              // like clicking the notification in GNOME
    dismiss(id)
    clearAll()                // non-resident notifications only, like GNOME's "Clear"
    setDnd(on)                // org.gnome.desktop.notifications show-banners = !on
    destroy()
}
```

- Source of truth: `Main.messageTray.getSources()`, `'source-added'` / `'source-removed'`,
  and each `Source`'s `'notification-added'` / `'notification-removed'` (GNOME 46
  `ui/messageTray.js`). Never touches GNOME's banners.
- Snapshot:

```js
{
  dnd: boolean,
  items: [{id: string, app: string, title: string, body: string, time: number /* unix sec */, gicon: Gio.Icon | null}],  // newest first
}
```

- `id` is stable for a notification's lifetime (e.g. a counter stored in a WeakMap).

## Contract 3 — `ui/views/dashboard/dashboardView.js`

Standard view interface (see `ui/views/osdView.js`, `mediaView.js`):

```js
export class DashboardView {
    constructor(actions)
    autoExpand = false            // opens on click like media
    compactSize = [w, 32]         // idle pill; width fits its text
    expandedSize = [560, 330]
    compactActor                  // idle pill content
    actor                         // the tabbed dashboard
    trayBox                       // St.BoxLayout; integration reparents tray indicators into it
    update(data)
    setExpanded(expanded)
    setActive(active)             // optional; false when another activity took the island
    destroy()
}
```

`actions`: `{setDetail(on), activate(id), dismiss(id), clearAll(), setDnd(on)}`.
The view calls `setDetail(true)` only while expanded **and** on the System tab.

`data` passed to `update()`:

```js
{
  time: '1:31 PM',                 // already formatted to the user's 12/24 h setting
  date: 'Wednesday, 9 December',
  now: GLib.DateTime,              // for the calendar (today, current month)
  weekStart: 0..6,                 // Shell.util_get_week_start(): 0 = Sunday
  sysmon: <Contract 1 snapshot>,
  notifications: <Contract 2 snapshot>,
}
```

- Compact: time, CPU %, RAM % with small symbolic icons; tabular figures.
- Expanded: tab bar (Calendar / System / Notifications, notification count badge), the
  tab content, the tray row along the bottom. Mouse wheel over the tab bar switches tabs.
- Calendar tab: big time + full date, month grid with today highlighted, ‹ › month
  navigation and a "today" reset; respects `weekStart`.
- System tab: btop-like but island-styled (black, white text, accent bars): CPU total bar +
  60-sample history graph (St.DrawingArea or bar strips) + per-core mini bars; RAM and swap
  bars with used/total; disk bar; network ↑/↓ rates with history; uptime + load; process
  table (name, CPU %, memory).
- Notifications tab: list (app icon, app · relative time, title, body clamped to 2 lines),
  click → activate, ✕ → dismiss, "Clear all", DND switch. Empty state text.
- All styling in `stylesheet.css` under `di-dash-*`. No network, no file I/O.
