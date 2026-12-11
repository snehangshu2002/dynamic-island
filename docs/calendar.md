# Calendar tab: events and world clocks

The Calendar tab shows a month grid (day buttons, a dot under days with events, a ring on
today), the picked day's events with a line to add one, and up to three World Clocks cities.

## Data (providers, no UI)

| File | Role |
|---|---|
| `core/eventParse.js` | Pure parser for "Dinner 8pm", "Standup 9:00-9:15", "Gym at 7pm", bare text (all day). Port of Isle's `calendar.rs`; `node tests/unit/eventParse.test.mjs` checks it. |
| `providers/localEvents.js` | Own events in `$XDG_DATA_HOME/dynamic-island/events.json` (`{title, date, start, end}`; ids are assigned on load), async load/save, 2000 events max, older than 400 days dropped on load. |
| `providers/desktopCalendar.js` | Opt-in (`show-desktop-calendars`), read-only. Reads `Main.panel.statusArea.dateMenu._eventSource` (checked on GNOME Shell 46.0). Wraps its `requestRange` so the server is asked for the union of the shell's range and ours; restored on disable or when the setting goes off. A source without `requestRange`/`getEvents` quietly disables the feature. |
| `providers/calendarEvents.js` | Merges both (desktop blue, own orange): `eventsOn(date)`, `busyDays(year, month)`, `add(date, text)`, `remove(id)`, `setRange(begin, end)`, `connect(cb)`. |
| `providers/worldClocks.js` | `org.gnome.shell.world-clocks` `locations`, first three cities west to east; missing schema means no strip. |
| `providers/calendarAlarm.js` | `event-alarm-minutes` before a timed event (0 = off): a 30 s nap loop pushes a `calendar` alert through the shared alert activity, once per occurrence. Only alarm moments crossed while running fire, so re-enabling after a lock never repeats one. |

`core/extras.js` creates them and hands `{calendar, worldClocks}` to the view with
`setCalendarModel()`; the view (`calendarTab.js`, `monthGrid.js`, `agenda.js`,
`worldStrip.js`) never reads files or D-Bus itself.

Event titles are shown but never logged.
