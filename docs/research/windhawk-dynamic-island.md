# How "Dynamic Island for Windows" works, and what to take from it

Source studied: Windhawk mod `dynamic-island-for-windows` v1.4.0 (MIT, by devcode90 and
contributors), `mods/dynamic-island-for-windows.wh.cpp` in `ramensoftware/windhawk-mods`,
read on 2026-12-09. It is one 24,000-line C++ file that Windhawk compiles on the user's
machine, so the source was read directly; there was no binary to decompile.

Nothing here can be copied as-is: it is Win32 + Direct2D. What carries over is the design.

## 1. Architecture

| Piece | Windhawk mod | Ours |
|---|---|---|
| Process | Own process (`windhawk.exe` tool mod), one layered topmost window | Inside gnome-shell, `St.Widget` in top chrome |
| Threads | One per source: render, media (SMTC), audio, weather, lyrics, notifications, Bluetooth, keyboard hook, mouse hook | Single main loop, async D-Bus |
| State | One `SharedState` struct of per-source "snapshots" behind a mutex; render thread copies it every frame | `ActivityQueue` of activity objects |
| Choosing what to show | `ChooseActivities()` rebuilds an ordered list every frame from snapshots that are `active && now < expiresAt` | `current` = highest priority in queue; timeouts remove entries |
| Rendering | Direct2D, every frame, up to monitor refresh rate | Clutter actors + `ease()` |
| Animation | Hand-written spring physics (see §3) | `ease()` 280 ms `EASE_OUT_QUAD` |

The core idea matches ours: **sources write state, one place decides what's on screen**. Theirs is
"poll snapshots every frame"; ours is event-driven. Ours is a better fit for GNOME Shell, so keep it.

### Priority order (from `ChooseActivities`, highest first)

Lookup → Clipboard → Caps Lock → USB device → Bluetooth device → Do Not Disturb → Volume →
Brightness → Notification → Battery low → Progress → Timer → Media → Idle

Short alerts are on top, ongoing things (timer, media) at the bottom, same as ours.

## 2. Ideas worth taking for the parts we already have

These improve MVP features rather than adding new ones.

1. **Split pill (two activities at once).** If two activities are active, the mod draws the first
   at full size and the second as its own small pill 12 px to the right. Total width =
   `primary.width + secondary.width + 12 * scale`, height = the taller one. CLAUDE.md already
   asks for this ("others can show as a small indicator"). Example: a task spinner next to
   compact media, rather than the task replacing media.
2. **Different speeds for growing and shrinking.** Expanding is stiffer and faster
   (stiffness 380, damping 26), collapsing is softer and slower (200 / 28), resting is 280 / 24. Growing
   feels responsive and shrinking feels calm. For us: e.g. expand 250 ms `EASE_OUT_BACK`,
   collapse 320 ms `EASE_OUT_QUAD`.
3. **"Nudge" when a new activity takes over.** When the primary kind changes, the pill is pushed
   6 px up and springs back. It's a cheap way to make a change noticeable. For us: one short
   `ease({translation_y})` there and back.
4. **Animation style setting.** Smooth / Default / Bouncy / Snappy just scale stiffness and damping
   (×1/1.35, ×1/1, ×1.1/0.70, ×1.5/1.25) plus a speed multiplier. In Clutter, map them to easing
   modes (`EASE_OUT_QUAD`, `EASE_OUT_CUBIC`, `EASE_OUT_BACK`, `EASE_OUT_EXPO`) and durations.
   True spring physics would mean animating every frame by hand, which CLAUDE.md rules out.
5. **Media: expand only on track change.** They had a bug (#4738) where the island stayed
   expanded for as long as music played. Fix: treat only the first 5 s after a *title change*
   as an alert, then return to compact. Short-video feeds that change "track" every few seconds
   are excluded from this. Our media view is compact unless clicked; this would add a brief
   auto-peek on track change.
6. **Hover to expand, plus "pinned".** Hovering expands the pill and moving away collapses it
   (setting `expandOnHover`; otherwise click). The right-click menu can pin it open.
7. **Click-through when idle.** While idle, unhovered and not pinned, the window ignores mouse
   input so it never blocks clicks underneath. For us: `reactive = false` while idle if this
   turns out to matter.
8. **Auto-hide when idle** (`autoHideIdleSeconds`, −1 = hide whenever there's nothing to show).
   Alerts still show; hovering the top edge brings the pill back.
9. **Full-screen handling** — both hide in full screen. They also handle the Snipping Tool overlay
   separately (the island must not jump above it). The GNOME equivalent is screenshot UI:
   `Main.screenshotUI` should hide the island too. Worth checking.
10. **Album-art accent colour.** Media surfaces get a faint tint sampled from the cover art.
    For us: load the art with `GdkPixbuf` asynchronously, average a downscaled copy, set a
    `background-color` with low alpha. Small and noticeable.
11. **Settings they expose that we don't:** position (6 anchors), X/Y offset, size scale, text
    scale, target monitor (incl. "follow mouse"), theme presets, translucency. Only size scale
    and monitor choice seem worth it for v0.1.

## 3. Their full feature list, mapped to GNOME

Fit: ✅ worth doing soon · 🟡 later / `docs/ideas.md` · ❌ skip

| Feature | How the mod does it | GNOME route | Fit |
|---|---|---|---|
| Media + controls, source switch dock | Windows SMTC | MPRIS (done) | ✅ done |
| Volume / brightness flyout | Core Audio callback, WMI brightness | `osdWindowManager` patch (done) | ✅ done |
| Caps Lock / Num Lock | Low-level keyboard hook | `Clutter` keymap `state-changed` | ✅ tiny, fits OSD view |
| Generic notifications | `UserNotificationListener` | `Main.messageTray` `source-added` (OTP provider already does this for GSConnect) | 🟡 would compete with GNOME banners; product decision |
| Clipboard preview | Clipboard listener + image thumbnail | `Meta.Selection` `owner-changed` | 🟡 privacy-sensitive; opt-in only |
| Battery low / charging | `GetSystemPowerStatus` | UPower D-Bus `DisplayDevice` | ✅ small |
| Bluetooth connect + battery | BLE GATT battery service + classic BT | UPower devices (headset battery) + `GnomeBluetooth` | 🟡 medium |
| USB device plugged | `WM_DEVICECHANGE` | `Gio.VolumeMonitor` `mount-added` | 🟡 small |
| Mic / camera in use dots | Registry `CapabilityAccessManager` | PipeWire node monitoring; no simple Shell API in 46 | 🟡 hard |
| Do Not Disturb change | WNF subscription | `org.gnome.desktop.notifications show-banners` | ✅ tiny |
| Progress (copy/download) | Taskbar progress | No general Linux equivalent; our task provider covers terminals | ❌ (tasks cover it) |
| Focus / Pomodoro timer | Built in | Fits the developer angle; could reuse task view | 🟡 |
| Synced lyrics | LRCLIB HTTP + disk cache | Same API; network call → opt-in | 🟡 out of scope |
| Audio spectrum / waveform | WASAPI loopback + FFT | PulseAudio/PipeWire monitor; heavy | ❌ |
| Weather | wttr.in | — | ❌ already in ideas.md |
| Hardware monitor / game FPS | PDH counters | — | ❌ already in ideas.md |
| Calendar grid | Built in | GNOME already has one in the top bar | ❌ |
| File tray (drag files onto island) | OLE drag-drop | — | ❌ already in ideas.md |
| Quick Lookup (Wiktionary) | Hotkey + HTTP | — | ❌ |
| Themes, blur/acrylic, 12 languages | D2D + DWM | CSS + gettext | 🟡 later |

## 4. What to take from their history

The comments reference many of their bug reports. Several apply to us:

- **Settings read from another thread caused use-after-free** → our single main loop avoids this.
  Keep providers async and off any threads.
- **Idle width was fixed and clipped long clock strings** (#5086) → measure text before sizing;
  don't hard-code widths for text-driven pills.
- **A module's toggle only blocked its event, not its display** (Caps Lock bug) → check the
  setting where the activity is *chosen*, not only where it's produced.
- **Terminal notifications are filtered by default** to avoid build-script spam. Relevant if we
  ever show generic notifications: our task alerts already cover terminals.
- **Hidden island fully parks its render thread** → for us, make sure no timers or polling run
  while the island is hidden or idle (media position polling already stops on collapse).

## 5. Suggested next steps

Keeping to the project's positioning (task alerts + OTP first), in order:

1. Island shell polish: split pill, separate grow/shrink timing, nudge on change, style setting.
2. Media: 5 s auto-peek on track change, album-art accent tint.
3. Small OSD-style alerts: Caps Lock / Num Lock, Do Not Disturb toggled, battery low / charging.
4. Then decide on generic notifications and clipboard (both change the product's scope).

Per CLAUDE.md, items 3 and 4 are new features outside the MVP list and need a go-ahead first.
