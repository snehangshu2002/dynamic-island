# Plan: fluid island redesign (springs, icon tabs, calendar events)

Status: **approved 2026-12-11.** Choices: default = calm spring; GNOME calendars = opt-in switch;
extras = world clocks, reminders tab, call tab, System tab restyle (phases 5–6).

Reference: [zickrian/isle](https://github.com/zickrian/isle) (commit `94e0e02`, GPL-3.0-or-later).
Design rules: `.claude/skills/apple-design/SKILL.md` (interruptible springs, velocity carry,
symmetric enter/exit paths, feedback on press, reduced motion).

## 0. License (decided 2026-12-11)

We copy code from Isle, which is GPL-3.0-or-later, so the project moves from
GPL-2.0-or-later to **GPL-3.0-or-later**. The "or later" wording allows this, and
snehangshu2002 is the only author.

- `LICENSE` → full GPL-3.0 text, then the README badge, CLAUDE.md's "License" line plus a "Decided" entry, and any other
  hit from `grep -rn "GPL-2"` (today: LICENSE, README.md, CLAUDE.md).
- Each copied file keeps Isle's copyright line, and we add ours below it:
  `SPDX-License-Identifier: GPL-3.0-or-later`.
- `NOTICE-isle.md` lists which files or functions came from Isle. Isle's `NOTICE-lucide.txt` is
  kept if we take the Lucide-based calendar icons. Brand logo SVGs (claude, openai, grok, …) are **not** copied.
- The new top-level `icons/` folder and the NOTICE files go into the `zip` line in `.github/workflows/release.yml`,
  the `pack` command in CLAUDE.md and the one in `docs/development.md`.

## What we take, adapt, and skip

| From Isle | Verdict | Why |
|---|---|---|
| `src/spring.js` (spring physics with velocity carry and a frame driver) | **Copy** | The heart of the "fluid" feel: you can interrupt or retarget it with no jolt |
| Island pill morph: width, height and radius on springs, radius tied to size | **Adapt** into `ui/island.js` | Ours eases the size but leaves the corner radius on a 280 ms CSS transition, so they drift apart |
| `_showView` cross-fade (8 px shift, the direction follows grow/shrink, resumes mid-fade) | **Adapt** | Ours restarts the incoming content at opacity 0 when interrupted |
| Expanded tab strip: icon buttons, only the open tab shows its name (clip width eases 260 ms), `-fill` icon when active | **Copy/adapt** into `dashboardView.js` | Fixes "sections become icons" |
| `showPage` slide + fade (48 px, 260 ms, direction-aware) | **Copy** | Our tabs switch with no animation at all |
| Header width reserved for the longest name | **Copy** | Switching tabs never resizes the island |
| Scroll and keyboard paging (Ctrl+Tab, Ctrl+1…9) | **Adapt** | We already have `scrollStepper.js` |
| `icons/*.svg` (outline + `-fill` pairs) | **Copy** the ones we use | Consistent icon set |
| `widgets.js` `playMotion` (bounce, ring, shake, rise) | **Copy** | Alert motions for OSD, task-finished and OTP |
| Calendar: month grid with busy dots, agenda list, inline "Dinner 20:00" entry, event alarms | **Adapt** | Isle stores events in its Rust daemon, so we need our own GJS store and parser |
| `worldClocks.js` | **Copy** (optional) | Small, pure GJS |
| Glass backdrop (`glass.js`) | **Skip** | Clones and blurs every window under the island: heavy, and risky on EGO |
| GLSL shape shader and shoulders (`island.js` `ShapeFill`) | **Skip for now** | Our notch ears already do this; a later option |
| Rust daemon features: Usage, lyrics, phone share, Pomodoro, app usage | **Skip** | EGO can't ship binaries; outside our positioning |
| Self-updater, reading other apps' tokens | **Never** | EGO review blockers |

## Phases

Phases run **one after another**, each by its own subagent. Every phase touches `stylesheet.css`, and the
headless shell tests must not run at the same time (they crashed the desktop before). Each phase passes its tests
before the next one starts. One owner per phase for the gschema file, prefs.js and the CSS.

### Phase 1: spring engine and pill morph (agent A)

Files: new `core/spring.js` (copied from Isle), new `ui/islandMorph.js` (the spring morph; `ui/island.js` is already
587 lines), `ui/island.js`, `ui/splitPill.js`, `stylesheet.css` (`.di-island` transition rule), the gschema file
(`animation-style` choice + default), `prefs.js` (style labels at lines 21-28), and `tests/nested/t_style.sh` / `t_polish.sh`.
Those tests read `get_transition('width').duration`, which a spring doesn't have.

1. Copy `spring.js`. Presets, following Apple's damping-ratio guidance:
   With mass 1, stiffness = (2π/response)² and damping = 4π·ζ/response.
   - `CALM`: ζ = 1.0, response 0.4 s → **k ≈ 247, c ≈ 31**. The default for open and close.
   - `LIVELY`: Isle's `ISLAND`, **k 155, c 18** (ζ ≈ 0.72, ~3.6% overshoot). Only for momentum-like events (takeover flash, nudge).
2. Drive the island's `width`, `height` and `radius` from springs through one `SpringDriver`. The radius is
   set from JS instead of by the CSS transition. The inline `border-radius` style is written **only when the rounded
   pixel value changes**, and Phase 1 measures it with frame timings in the headless test. `_animateTo` retargets, and velocity carries over.
3. Add a new `animation-style` value, `spring` (proposed as the **new default**). Keep the existing styles on `actor.ease()`
   for users who chose them.
4. Content cross-fade as in Isle `_showView`: resume from current opacity and translation, and shift the direction from grow/shrink.
5. `nudge()` on the spring style injects velocity (rubber-band) instead of the translation hop.
6. Reduced motion: the GNOME `enable-animations` setting off → springs `reset()` to the target (no motion).
7. CLAUDE.md exception, like the mascot's: the spring driver ticks per frame **only while a spring is unsettled**, and stops at rest.

### Phase 2: icon tab strip and page transitions (agent B, parallel to A)

Files: `ui/views/dashboard/dashboardView.js` (split: new `tabStrip.js`), new `icons/` folder (+ release zip/pack lines),
`stylesheet.css` (only the `di-dash-tab*` rules), the tests that reference `_tabButtons` and `_showTab`.

1. `TABS` becomes a registry `{id, title, icon, iconFill}`. The strip renders icon buttons, and only the active
   tab shows its name (clip-width ease 260 ms EASE_OUT_CUBIC). The active tab gets the `-fill` icon and the `:checked` pill.
   Badges become dots or counts on the icon.
2. Press feedback on press-down (scale 0.94 over 80 ms), not on click.
3. Page switch: direction-aware 48 px slide + fade over 260 ms. Interrupting mid-slide resumes from the live
   translation and opacity. Exit and entry use the same axis (spatial consistency).
4. Reserve header width for the longest tab name. Keep wheel/touchpad stepping; add Ctrl+Tab /
   Ctrl+Shift+Tab and Ctrl+1…9 while the dashboard has key focus.
5. Update `t_dashboardview.sh`, `t_dashboard.sh`, `t_trackpad.sh` and `t_extras.sh` for the renamed internals.

### Phase 3: calendar with events (agent C, after B)

Files: new `providers/calendarEvents.js` (data, no UI), new `core/eventParse.js`,
`ui/views/dashboard/calendarTab.js` (split: `monthGrid.js`, `agenda.js`), schema keys.

1. **Store:** `~/.local/share/dynamic-island/events.json` (the same folder as `providers/notes.js`). It holds `{id, title, date, start, end}`. Async Gio
   load/save with a 2000-event cap. Not logged.
2. **Desktop calendars (read-only, opt-in, off by default):** read GNOME's own EDS events through
   `Main.panel.statusArea.dateMenu._eventSource`, as Isle does. Checked on GNOME 46.0: `setEventSource` is at
   `ui/dateMenu.js:984` and `DBusEventSource.requestRange/getEvents` at `ui/calendar.js:374/391`. The calendar server
   keeps one range for every caller, so like Isle we wrap `requestRange` to ask for the union of the shell's range and
   ours, and put the original back on disable. If the shape doesn't match, the feature turns itself off quietly and
   only our own events show.
3. **Parser** (JS port of Isle's Rust rules): "Dinner 8pm", "Standup 9:00-9:15", "Gym at 7",
   bare text = all day. Show a live preview of the parsed time in the entry.
4. **UI:** clickable day cells with busy dots; an agenda for the selected day; an inline entry ("e.g. Dinner 20:00")
   with Enter to add; × on hover to delete our own events; events that have ended are dimmed. New rows slide in (220 ms).
5. **Alarm:** N minutes before a timed event (setting, default 10), push an `alert` activity to
   the island (bell `ring` motion). Use 30 s naps so a suspend can't skip it.

### Phase 4: alert motions (agent A, after Phase 1)

Copy `playMotion`/`MOTIONS` into `ui/motions.js`. OSD = `rise`, task fail = `shake`,
task success / OTP = `bounce`, calendar alarm = `ring`. Each motion is short, and reduced motion skips it.

### Phase 5: reminders tab and System restyle (agent E)

- Reminders/to-do tab: own JSON store in `~/.local/share/dynamic-island/todo.json` (async), Isle's tick → strike
  (scale_x 180 ms) → linger 900 ms → leave 260 ms; inline add/rename. Off by default as an optional tab.
- System tab: adopt Isle's bar layout plus GPU busy % (`/sys/class/drm/*/device/gpu_busy_percent`) and temperature
  (hwmon/thermal), async reads only while the tab is on screen.

### Phase 6: call tab (agent F)

- Detect a call: an app holding the mic through Gvc mixer source-outputs, plus `Shell.WindowTracker`
  (port of Isle `call.js` + `callServices.js`). Pure GJS; no `/proc` scraping beyond what Isle does.
- Tab appears only during a call: app, duration, mute toggle, "back to call", live window preview clone.

World clocks go into Phase 3 (strip under the agenda, from `org.gnome.shell.world-clocks`).

### Optional (chosen ones moved into phases 3, 5 and 6)

- World clocks strip in the calendar (pure GJS, small).
- Reminders/To-do tab (own JSON store, Isle's tick-and-strike animation).
- Call tab (detects an app using the mic, live window preview).
- System tab restyle with Isle's GPU/temperature bars.

## Verification

- Headless runner, one test at a time: `tests/nested/run.sh tests/nested/t_<x>.sh`. Run
  dashboardview, dashboard, extras, trackpad, polish, style and calendar (new). The log must have no JS ERROR.
- Enable → disable ×3 leaves no `di-` actors and no running spring timeline.
- Screenshots of each tab and mid-animation frames go to the scratchpad for review.
