# CLAUDE.md — Dynamic Island for GNOME

## Project overview

A GNOME Shell extension that adds a pill-shaped "dynamic island" at the top-center of the screen. It stays small while idle and expands to show live activity: media, system pop-ups, developer task alerts and phone OTPs.

**Positioning:** GNOME already has several island extensions (music, volume, battery, clipboard). This one stands out with **developer task alerts** and **one-tap OTP copy from the phone**. Don't add features that make it look like every other island before those two work well.

- Project name: `TBD` (placeholder `dynamic-island`; the names "Island", "Isle" and "Dynamic Island" are already taken on extensions.gnome.org)
- UUID: `notchbar@snehangshu2002.github.io` (renamed from `dynamic-island@...` on 2026-12-10, before EGO approval); schema `org.gnome.shell.extensions.notchbar`
- Target: GNOME Shell 46+ (ESM extension format), Wayland first, X11 should still work
- Language: GJS (JavaScript, ES modules), St/Clutter for UI, CSS for styling
- License: GPL-3.0-or-later (moved from GPL-2.0-or-later on 2026-12-11; files with a third-party copyright line must keep it)

## MVP scope (v0.1)

Build in this order. Each step should work on its own before starting the next.

1. **Island shell:** an idle pill at top-center that expands/collapses with smooth animation and handles fullscreen (hide) and multi-monitor (primary only for now).
2. **Now playing (MPRIS):** album art, title/artist, play/pause/next/prev, progress bar, switch between active players.
3. **Volume and brightness OSD:** replace GNOME's default OSD pop-ups with an island animation.
4. **Developer task alerts:** a long-running terminal command shows a spinner and elapsed time, then a success or failure flash when it finishes.
5. **OTP copy (via GSConnect):** detect OTPs in mirrored phone notifications, show them in the island and copy with one click.

**Out of scope for v0.1:** weather, cricket scores, cab ETA, Docker/system monitors, file drop zone, AI assistant, settings beyond the basics. Keep these in `docs/ideas.md`.

## Architecture

```
notchbar@.../
├── metadata.json          # uuid, name, shell-version, settings-schema
├── extension.js           # enable()/disable() only; wires everything up
├── prefs.js               # Adw preferences window
├── stylesheet.css
├── schemas/               # GSettings schema (.gschema.xml)
├── ui/
│   ├── island.js          # Pill container, expand/collapse states, animation
│   └── views/             # One view per activity (mediaView.js, osdView.js, taskView.js, otpView.js)
├── providers/             # Data sources; NO UI code here
│   ├── mpris.js           # D-Bus MPRIS watcher
│   ├── osd.js             # Intercepts Main.osdWindowManager
│   ├── tasks.js           # D-Bus service for terminal task events
│   ├── voice.js           # Voice agent process + shortcut (docs/voice-agent.md)
│   ├── otp.js             # Watches notifications from GSConnect
│   ├── sysmon.js          # /proc sampling (CPU, memory, network, disk, processes)
│   ├── notifications.js   # Message tray list for the dashboard
│   ├── dashboard.js       # Idle activity: clock + sysmon + notifications
│   ├── aiChat.js          # AI popup process, gemini/ollama CLI, optional API keys
│   ├── clipboardHistory.js# Last 15 copied texts, memory only, OTPs skipped
│   ├── notes.js           # Scratchpad file (async load/save)
│   └── weather.js         # Open-Meteo, opt-in (network)
├── icons/                 # Tab SVGs (outline + -fill); NOTICE-lucide.txt
├── tweaks/                # Optional shell tweaks (top bar, calendar, desktop); undone on disable
├── core/
│   ├── activityQueue.js   # Priority + timeout logic for what the island shows
│   ├── extras.js          # Wires mascot, AI chat, Super+I, clipboard, notes, weather to the dashboard
│   └── signals.js         # Helper for tracking/disconnecting signals
└── tools/
    ├── shell-hook.sh      # bash/zsh hook that reports commands to the extension
    ├── ai-popup.js        # GTK4 + WebKitGTK 6 popup for Gemini / ChatGPT (separate process)
    ├── voice-agent.js     # Voice: record → whisper.cpp → claude -p → Piper (separate process)
    └── voice-setup.sh     # One-time whisper.cpp build + speech model/voice download
```

**Core rule:** providers emit activities and the island renders them. A provider never touches UI; a view never talks to D-Bus.

### Activity model

Each provider pushes an activity object to `activityQueue`:

```js
{ id, source, priority, view, data, timeoutMs, sticky }
```

Priority (high → low): OTP > task finished > OSD > system alert (lock keys, Do Not Disturb, power, removable drive) > task running > media. Higher priority temporarily interrupts lower and then gives control back. Only one expanded activity at a time; others can show as a small indicator in the collapsed pill.

### Developer task alerts design

- The extension exports a session D-Bus interface, for example `io.github.<user>.DynamicIsland.Tasks`, with methods `Start(id, command)`, `Progress(id, fraction)`, `Finish(id, exitCode, durationSec)`.
- `tools/shell-hook.sh` uses `preexec`/`precmd` (zsh) or `DEBUG` trap/`PROMPT_COMMAND` (bash) to call `gdbus call` only for commands that run longer than a threshold (default 10s).
- Optional CLI wrapper `island run <cmd>` for explicit use (training scripts, builds).
- Never parse terminal output. Exit code + duration only.

### OTP design

- Depends on GSConnect being installed and the phone being paired. If it's missing, the feature disables itself quietly. Never crash or nag.
- Listen to the message tray for notifications whose source is GSConnect, extract a 4–8 digit code with a regex near keywords (OTP, code, verification).
- Never log or store OTP values. Clear the clipboard entry after a configurable timeout (default 60s) only if it still holds the OTP.

## Coding conventions

- ES modules (`import ... from 'gi://St'`, `resource:///org/gnome/shell/...`). No legacy `imports.*`.
- Every `connect()`, timeout, D-Bus proxy and monkey-patch created in `enable()` must be undone in `disable()`. Track them through `core/signals.js`.
- Don't create objects or connect signals at module top level; only inside `enable()`.
- No synchronous subprocess or file I/O on the main loop. Use async `Gio` APIs.
- Use `GLib.timeout_add` / `GLib.source_remove`, never `setTimeout` leftovers that survive disable.
- Animations: `actor.ease({...})` with durations of 200–350 ms. Never animate on every frame manually.
- Styling lives in `stylesheet.css` with class prefix `di-`. No inline styles except computed sizes.
- Keep files under ~300 lines; split views when they grow.
- Comments explain *why*, not *what*.

## Development workflow

```bash
# Link into the extensions folder
ln -s "$PWD" ~/.local/share/gnome-shell/extensions/notchbar@snehangshu2002.github.io

# Compile settings schema after changes
glib-compile-schemas schemas/

# Test in a nested session (GNOME 46–48)
dbus-run-session -- gnome-shell --nested --wayland
# GNOME 49+: nested mode was replaced by the devkit; check `gnome-shell --help` for your version

# Enable / disable
gnome-extensions enable notchbar@snehangshu2002.github.io
gnome-extensions disable notchbar@snehangshu2002.github.io

# Logs
journalctl -f -o cat /usr/bin/gnome-shell

# Build the zip locally (for a hand install only; releases come from CI)
gnome-extensions pack --extra-source=ui --extra-source=providers --extra-source=core --extra-source=tweaks --extra-source=prefs --extra-source=tools --extra-source=icons --extra-source=LICENSE
```

On Wayland the main session can't reload extensions without logging out, so always test in a nested session first.

## Releases

Releases are made by `.github/workflows/release.yml`, never by uploading a zip by hand. Full steps for humans: `docs/development.md#releasing`.

```bash
# 1. Bump "version-name" in metadata.json, commit, push
git commit -am "Bump version to X.Y.Z" && git push
# 2. Tag the bump commit with the same version and push the tag
git tag vX.Y.Z && git push origin vX.Y.Z
```

A `v*` tag push checks the tag equals `v` + `version-name` (fails first otherwise), validates the schema, builds the zip with plain `zip` (same file set as `gnome-extensions pack`; no `gschemas.compiled`) and attaches it to a GitHub release. It does **not** upload to extensions.gnome.org (EGO rejected the extension; releases are GitHub-only for now). EGO upload happens only from a manual run in the Actions tab with **publish** ticked, using the `EGO_USERNAME` / `EGO_PASSWORD` repo secrets (skipped if missing), and only for a build meant for EGO review. A manual run without **publish** builds only.

- Every EGO upload is a new version in the review queue: tick **publish** only for a build meant for review, never for routine releases.
- If you add a new top-level source folder, add it to both the `zip` line in the workflow and the `pack` command above.
- Never tag or push a tag without the user asking; it publishes a GitHub release. Never set the EGO secrets yourself; the user enters them (`gh secret set`).
- A tag that failed the version check can be moved: bump, then `git push origin :refs/tags/vX.Y.Z && git tag -f vX.Y.Z && git push origin vX.Y.Z`.

## Testing checklist (before every commit)

- [ ] Enable → disable → enable repeatedly with no errors in the journal
- [ ] Lock and unlock the screen (extensions get disabled/re-enabled)
- [ ] No leftover actors or signals after disable (check with Looking Glass, `Alt+F2` → `lg`)
- [ ] Fullscreen video hides the island
- [ ] Works with no media player, no GSConnect and no shell hook installed

## extensions.gnome.org review rules to respect

- Clean up everything in `disable()`
- No minified or obfuscated code; no bundled binaries
- No telemetry and no network calls unless the user enables a feature that needs them
- `metadata.json` lists only GNOME Shell versions that were actually tested

## Decided

- OSD (2026-12-09): replace GNOME's volume/brightness OSD with the island, with a safeguard. Patch `Main.osdWindowManager.show` only if its shape matches what was checked (GNOME 46); take over only calls that carry a numeric level; anything else, or any error, falls through to GNOME's own OSD. `disable()` restores the original.

- Shell tweaks (2026-12-09): the user is dropping Just Perfection and Open Bar, so the island also carries the handful of shell tweaks they used, written fresh (Just Perfection is GPL-3.0-only; nothing is copied). They live in `tweaks/`, are all off by default, each is undone when its switch goes off or on disable, and they are shown on a separate "Desktop" prefs page. Only tweaks the user actually used; this is not a general tweak tool.

- Island dashboard (2026-12-09): the top bar keeps only Quick Settings (plus the screen recording/sharing privacy indicators). The idle island shows time + CPU + RAM; clicking it opens a tabbed dashboard (Calendar / System (btop-style) / Notifications) with the top bar's tray icons in a row. This overrides "Docker/system monitors" being out of scope. Design and data contracts: `docs/dashboard.md`. Detailed system sampling runs only while the System tab is on screen.

- Look and motion (2026-12-09): the island follows the style of rajsriv/dynamic-island-for-windows (black pill, hairline white edge, 13px/11px type, a light sweep on takeover, drifting album-colour glows while media plays). That repo has no license, so only the look is taken; the code is written fresh. Its 850 ms ease-out-expo reshape is the new default 'Fluid' animation style, an exception to the 200–350 ms rule below; the other styles keep to that rule.

- Extras (2026-12-09): on the user's request the island also gets, beyond the MVP list: a pointer-tracking mascot bot in the idle pill (on by default), AI chat (Gemini/ChatGPT web popup in its own process with no API key by default; local `gemini`/`ollama` CLI or an optional stored API key inside the AI tab; Super+I toggles it), and opt-in dashboard widgets: clipboard history (memory only, OTPs never kept), scratchpad, weather (Open-Meteo, network only when turned on). This overrides "AI assistant" and "weather" being out of scope. AI prompts/replies and clipboard/notes text are never logged. The idle pill now defaults to mascot + date + time (2026-12-09, user's choice); time + CPU + RAM and time-only stay as options. Default mascot: a walking pixel critter. The mascot polls the pointer every 45 ms while on screen, an agreed exception to the no-per-frame-animation rule.

- Banner takeover (2026-12-09): whether the island or GNOME shows a notification's banner is decided once, when it arrives. The screenshot UI no longer blocks the island's peek; only peek off, a real fullscreen window, a hidden island or something more important on it leave the banner to GNOME. CRITICAL notifications always use GNOME's banner.

- Voice agent (2026-12-09): on the user's request, a Siri-like voice agent with Claude Code (`claude -p`) as the agent; no local LLM (Ollama and VoiceStudio were dropped as too heavy). Super+Alt+Space toggles listening; whisper.cpp small (multilingual: English, Hindi, Bengali) does speech-to-text; Piper speaks English/Hindi replies, other languages are shown only. It runs your own Claude Code permissions (no permission flags). It is off by default, runs as a separate process, and its only network use is Claude itself. Speech files (~0.65 GB) come from `tools/voice-setup.sh`, never from the extension. Design: `docs/voice-agent.md`.

- Redesign (2026-12-11): default motion is a critically damped spring (`animation-style` `spring`); its driver ticks per frame only while a spring is unsettled, an agreed exception to the no-per-frame rule. Dashboard sections are an icon tab strip (`ui/views/dashboard/tabRegistry.js`); the calendar has local events plus opt-in read-only GNOME calendar events (guarded `requestRange` wrap, GNOME 46); extras: world clocks, reminders tab, call tab, System restyle. Copyright lines at the top of copied files are required by the GPL and must never be removed; no other third-party credit is kept (user's choice).

## Open decisions

- Final project name and UUID
- Which GNOME versions to officially support (proposal: the current release and the one before)
- Shell hook distribution: manual source line in `.zshrc` vs. a setup command in prefs

## Working with Claude on this repo

- Ask before adding a new feature outside the MVP list.
- Prefer small, reviewable changes: one provider or view per change.
- When touching GNOME internals (`Main.*`, OSD, message tray), name the GNOME version you checked against, because these APIs change between releases.
