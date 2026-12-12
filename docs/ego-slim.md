# Slim build for extensions.gnome.org (EGO)

Status: proposal, 2026-12-12. Nothing here is decided. Line counts come from `wc -l` on the main branch today.

## 1. Goal and what reviewers look for

Goal: get one version through EGO review. The full extension stays on GitHub releases. Main keeps every feature in CLAUDE.md "Decided".

What the reviewers check (see the "must not be AI-generated" rule in the GNOME review guidelines):

- Size. Large amounts of code that nobody needs are a reason to reject. Reviewers read the whole zip.
- Style. Code, comments and naming should look like one human author. Prompt-like or over-explained comments count against us.
- Real APIs only. No made-up functions or properties.
- AI as a tool is allowed, but the author must be able to explain every file.

The automated checker also flagged these. They must be fixed or justified:

- `St.Clipboard` in core/extras.js, providers/clipboardHistory.js, providers/shelfActions.js, ui/views/otpView.js.
- `run_dispose` in core/spring.js: already removed.
- Unreachable tools/*.js: ai-popup.js, shelf-dnd.js, voice-agent.js.
- Signals not disconnected in extension.js.

## 2. Proposed EGO feature set

The CLAUDE.md MVP, nothing else:

1. Island shell: idle pill, expand/collapse, hide on fullscreen, primary monitor only.
2. Now playing (MPRIS).
3. Volume and brightness OSD.
4. Developer task alerts (D-Bus service plus tools/shell-hook.sh).
5. OTP copy from GSConnect notifications.

GitHub-only: dashboard and all its tabs, mascot, shelf and drag-and-drop, AI chat, voice agent, clipboard history, notes, reminders, calendar, world clocks, call tab, weather, sysmon, notification peek, timer, system alerts (lock keys, DND, power, removable, Bluetooth), privacy dots, split pill, notch ears, light sweep and glows, spring motion, and all tweaks/.

How things depend on each other (from reading extension.js and core/extras.js):

- extension.js builds every view and provider in `enable()`. It is a single 832-line file. The slim build needs a rewrite, not a delete: most of it is dashboard, shelf, extras and mirror wiring.
- core/extras.js owns AI, clipboard history, notes, todo, calendar, weather, world clocks and the call bridge. All of it is GitHub-only. The only link back to the MVP is `noteOtpCopied` in OtpView, which the slim build drops.
- core/shelfBridge.js pulls in effectGuard, alerts, shelf and shelfActions. Shelf is self-contained, so it goes as one group.
- ui/island.js imports islandMorph (which uses core/spring.js), islandFx, notchEars and splitPill. Island needs trimming. islandMorph can move to plain `actor.ease()`, which removes `run_dispose`.
- mediaView imports artTint, visualizer and core/compat. Art tint and visualizer are decoration and can be removed.
- otpView uses `St.Clipboard`. That is the one clipboard use the slim build must keep (see section 5).
- providers/dashboard.js feeds the idle pill. The slim idle pill can be a plain clock, so it shrinks to a stub.

### Files that stay or get trimmed

Columns: file, class, lines today, lines in slim build.

| File | Class | Now | Slim | Note |
|---|---|---|---|---|
| extension.js | needs-split | 832 | 250 | rewrite: queue, 5 providers, island only |
| prefs.js | needs-split | 112 | 80 | basic page only |
| stylesheet.css | needs-split | 2216 | 550 | drop dashboard, shelf, mascot rules |
| schemas/...notchbar.gschema.xml | needs-split | 322 | 60 | only keys the slim build reads |
| core/activityQueue.js | keep | 77 | 77 | |
| core/compat.js | keep | 9 | 9 | |
| core/pager.js | keep | 75 | 75 | swaps between live activities |
| core/signals.js | keep | 55 | 55 | |
| providers/dashboard.js | needs-split | 97 | 40 | idle clock only |
| providers/mpris.js | keep | 317 | 317 | |
| providers/osd.js | keep | 145 | 145 | |
| providers/otp.js | keep | 118 | 118 | |
| providers/tasks.js | keep | 173 | 173 | |
| ui/contentFade.js | keep | 100 | 100 | |
| ui/island.js | needs-split | 584 | 350 | remove notch ears, split pill, shelf drag, mirrors |
| ui/islandMorph.js | needs-split | 207 | 120 | replace spring with ease() |
| ui/motions.js | keep | 99 | 99 | |
| ui/views/mediaView.js | needs-split | 414 | 300 | drop art tint and visualizer |
| ui/views/osdView.js | keep | 62 | 62 | |
| ui/views/otpView.js | needs-split | 142 | 120 | keep copy and guarded clear; drop mascot hook |
| ui/views/taskView.js | keep | 189 | 189 | |
| tools/shell-hook.sh | keep | 130 | 130 | run by the user, not loaded by the extension |

### Files that are GitHub-only (line count per file)

Every other source file. Not in the EGO zip, and not imported by the slim code.

- core/ (1298): alerts 25, callBridge 66, effectGuard 50, eventParse 159, extras 364, scrollStepper 88, shelfBridge 340, spring 134, uris 72
- providers/ (4375): aiChat 223, bluetooth 292, calendarAlarm 92, calendarEvents 164, call 307, callServices 74, clipboardHistory 146, desktopCalendar 119, dnd 37, localEvents 175, lockKeys 53, notes 108, notifications 315, pastedImages 94, power 108, privacy 196, removable 50, sensors 172, shelf 255, shelfActions 207, sysmon 386, timer 180, todo 172, voice 216, weather 145, worldClocks 89
- ui/ (531): islandFx 190, notchEars 183, splitPill 158
- ui/views/ (1732): alertView 83, artTint 88, mascotBot 387, notifBannerView 115, shelfItem 99, shelfView 365, timerView 280, visualizer 122, voiceView 193
- ui/views/dashboard/ (3391): agenda 236, aiTab 125, calendarTab 230, callPreview 155, callTab 146, clipboardTab 103, compactPill 82, dashboardView 313, format 77, graph 174, monthGrid 121, motion 41, notesTab 71, notificationsTab 196, pageSlider 103, reminderRow 129, remindersTab 343, systemTab 177, tabFactories 26, tabKeys 68, tabRegistry 27, tabStrip 212, timerTab 104, trayRow 45, widgets 37, worldStrip 50
- tweaks/ (941): desktop 175, forcedHide 40, quickSettingsLook 45, topBar 75, topBarLook 242, tray 124, tweakSet 54, wallpaperTone 186
- prefs/ (263): desktopPage 69, extrasPage 153, shortcutConflict 41
- tools/ (1251): ai-popup.js 177, shelf-dnd.js 613, voice-agent.js 363, voice-setup.sh 98
- icons/ (18 SVG tab icons): not needed, the dashboard tab strip is the only user.

Some notes on choices:

- spring.js is GitHub-only because the slim build uses `ease()`. That also clears the `run_dispose` finding without a code fix.
- Lock keys, DND, power, removable and Bluetooth alerts are not in the MVP list, so they are GitHub-only. Lock keys and removable (50 to 53 lines each) are the cheapest to add back if wanted.
- tweaks/ change the shell (top bar, calendar, wallpaper). Reviewers are likely to look hard at these, and they are not part of the MVP.

## 3. Estimated size

| | Lines |
|---|---|
| Today (all .js, .sh, .css, .xml listed above) | 20257 |
| Kept as is | 1549 |
| Trimmed files, after trimming | 1870 |
| Slim build | about 3420 |

That is about 17% of today's size. The trimmed numbers are estimates; extension.js and island.js are the biggest unknowns. Tests (tests/) and the container runner are not counted and stay on main.

## 4. Three ways to ship it

Reviewers read the whole zip in every case. Whatever is in the zip must be explainable.

### (a) Long-lived `ego` branch with the features deleted

- Pros: simple to reason about. The zip is exactly the branch. The review sees only code that runs. No dead imports.
- Cons: two code bases to keep in sync. Every bug fix in providers/mpris.js, osd.js, tasks.js, otp.js and the island needs a cherry-pick or merge. Merges will conflict in extension.js, island.js and the stylesheet from day one.

### (b) One tree, build-time file list, guarded dynamic import

The EGO release zip leaves out the GitHub-only files. extension.js loads optional features with `await import()` inside try/catch, so a missing file just means "feature absent".

- Pros: one code base, one history. The full release and the EGO zip come from the same commit.
- Cons: the optional-import code is itself extra code that a reviewer sees, and it is a pattern that can look odd. Checker findings can still hit the files that are in the tree if a path is wrong. Unit and nested tests need to run against both file sets, or the slim set is untested. The extension.js rewrite is still needed, because today it imports everything statically at the top.

### (c) Separate UUID and extension (a "lite" extension)

The lite extension is published on EGO. The full one stays on GitHub only.

- Pros: no risk of an EGO update overwriting the full install. Each extension has its own review history, schema and settings. The full one is free to keep using clipboard, subprocesses and tweaks.
- Cons: two names, two schemas, two sets of users to explain. Lite is still a second code base unless it shares code through a build step. Users who install both may run two islands at once, so they must be told to pick one.

### The same-UUID trap

If EGO and GitHub use the same UUID, a user with the full GitHub build who gets an EGO update has the slim build installed over it, and the extra features are gone. Options (a) and (b) have this problem unless the EGO version number and release notes make it very clear, or the UUIDs differ. Today the UUID is `notchbar@snehangshu2002.github.io`. Option (c) avoids the problem by design. For (a) and (b), a different UUID for the EGO build is also possible.

## 5. Checklist before the next EGO submission

- [ ] The author can explain every file in the zip and every function in it, out loud, without the AI.
- [ ] Remove comments that read like prompts or like long design notes. Short comments that say why, in the author's own words.
- [ ] Fix the checker findings: signals in extension.js are disconnected in `disable()`; no `run_dispose`; no unreachable tools/*.js in the zip.
- [ ] `St.Clipboard` appears only in otpView.js. Justify it in the review reply: copying an OTP to the clipboard needs it, and the clear-after-timeout only wipes the clipboard if it still holds the OTP. Say that OTP values are never logged or stored.
- [ ] No network calls, subprocess spawns or file writes outside the MVP features in the slim build.
- [ ] `metadata.json` `shell-version` lists only versions that were really tested. Today it lists 46 to 51. 47 to 51 were tested in test sessions only (podman containers), not on a real desktop. Decide whether that is enough for EGO, or list fewer.
- [ ] Enable and disable repeatedly with no journal errors. Lock and unlock. Look at leftover actors in Looking Glass.
- [ ] Zip made with the same file set the review will read (no tests, no docs, no compiled schemas).
- [ ] In the reply to the reviewer: say plainly that the project was built with AI assistance, that the slim version was cut down to the MVP on purpose, and that the author has gone through each remaining file. Do not argue; answer what they asked.

## 6. Open questions for the user

1. Which shipping way: (a) ego branch, (b) build-time file list with guarded imports, or (c) a separate lite extension?
2. Does OTP copy (and so `St.Clipboard`) stay in the EGO build? It is the one feature that needs the clipboard. If it goes, the slim build has no clipboard use at all, but loses one of the two selling points in CLAUDE.md.
3. Name and UUID for the EGO build. Same UUID as GitHub (risk: overwrites the full install), or a new one? The project name is still "TBD" in CLAUDE.md.
4. Should any system alerts (lock keys, removable drive) go back into the slim build, or is the MVP list the hard limit?
5. Which GNOME versions go in `shell-version` for the EGO build?
