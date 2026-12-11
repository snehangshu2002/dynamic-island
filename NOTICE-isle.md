# Code adapted from Isle

Parts of this extension are copied or adapted from **Isle**
(https://github.com/zickrian/isle, commit `94e0e02`), Copyright (C) zickrian,
licensed under the GNU General Public License v3.0 or later.

Each copied file keeps Isle's copyright notice. Files and functions taken from Isle:

| Our file | Isle source | Notes |
|---|---|---|
| `core/spring.js` | `gnome-extension/src/spring.js` | `Spring` and `SpringDriver` copied; presets replaced by `CALM` (k 247, c 31) and `LIVELY` (Isle's `ISLAND`, k 155, c 18); `SpringDriver` gained `stop()` and an idempotent `destroy()`; `Surge` left out (unused). |
| `ui/islandMorph.js` | `gnome-extension/src/island.js` (`morph()`, `_sync()`, `nudge()`) | Rewritten for our island: width/height/radius springs plus a spring for the split pill's room; radius written inline only when its whole-pixel value changes; nudge's 220 px/s width kick. |
| `ui/contentFade.js` | `gnome-extension/src/island.js` (`_showView()`) | Cross-fade timings (fade out 160 ms, fade in delayed 120 ms, 8 px slide that outlasts the fade by 80 ms) and resuming from the current opacity/offset; slide direction is mirrored (content rises on grow). |
| `ui/views/dashboard/tabStrip.js` | `gnome-extension/src/expanded.js` (tab strip) | Icon tabs, name clip that eases open, `TAB_OPACITY`, width reserved for the longest name. |
| `ui/views/dashboard/pageSlider.js` | `gnome-extension/src/expanded.js` (`showPage()`) | 48 px direction-aware slide + fade, 260 ms; resumes from live values. |
| `ui/views/dashboard/motion.js` | `gnome-extension/src/widgets.js` (`easeTo`, `icon()`) | Icon loader with theme fallback. |
| `icons/isle-*.svg` | `gnome-extension/icons/` | calendar, gauge, bell, timer, shelf, clipboard, tasks, phone, text, sparkle (outline + fill). No brand logos. Lucide-derived icons: see `icons/NOTICE-lucide.txt`. |
| `ui/motions.js` | `gnome-extension/src/widgets.js` (`MOTIONS`, `playMotion`) | bounce, pulse, ring, rise, shake; made interruptible and destroy-safe. |
| `core/eventParse.js`, `providers/localEvents.js` | `crates/isle-core/src/calendar.rs` | JS port of the event text parser, limits (2000 events, 400 days) and sort order; unit cases from its tests. |
| `providers/desktopCalendar.js`, `providers/calendarEvents.js` | `gnome-extension/src/pages/calendar.js` (`_bindSource`, `_unbindSource`, `_askRange`, `_eventsOn`, `_busyDays`), `calendarRules.js` (`spanOf`) | Read-only desktop calendar binding with the union `requestRange` wrap. |
| `providers/calendarAlarm.js` | `gnome-extension/src/pages/calendar.js` (alarm), `calendarRules.js` | Once-per-occurrence alarm rule. |
| `providers/worldClocks.js` | `gnome-extension/src/worldClocks.js` | `offsetText`, `dayText`, `readCities`. |
| `ui/views/dashboard/remindersTab.js`, `reminderRow.js` | `gnome-extension/src/pages/tasks.js` | Check ring, strike/linger/fold timings, inline rename, add row. Storage is our own JSON (`providers/todo.js`). |
| `providers/sensors.js`, System tab meter CSS | `gnome-extension/src/systemMonitor.js`, `pages/system.js` | GPU busy / temperature sensor discovery and parsers; bar look. |
| `providers/callServices.js`, `providers/call.js` | `gnome-extension/src/callServices.js`, `call.js` | Call app/browser tables and detection logic (simplified; no pactl). |
| `ui/views/dashboard/callTab.js`, `callPreview.js` | `gnome-extension/src/pages/call.js` | Preview crop/layout maths and corner masking. |

Isle's calendar icons derive from Lucide (ISC License), see `icons/NOTICE-lucide.txt`;
`icons/isle-sparkle-symbolic.svg` is Lucide "astroid" (ISC), credited inside the file.
