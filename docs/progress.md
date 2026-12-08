# v0.1 progress

Tested against GNOME Shell 46.0 (Wayland, nested session via `tests/nested/run.sh`).

Legend: `[x]` done and verified in nested session · `[ ]` not done · `[~]` blocked

## Step 1 — Island shell
- [x] 1a `ui/island.js` + `core/activityQueue.js` wiring: pill at top-center of primary monitor, queue push expands (360×84, re-centered), timeout collapses, enable/disable/enable leaves exactly one/zero `di-island` actors
- [ ] 1b Remove the temporary click toggle in `extension.js` (do this with 2b, once a real view exists)

## Step 2 — Now playing (MPRIS)
- [ ] 2a `providers/mpris.js` — watch `org.mpris.MediaPlayer2.*` names, metadata, playback status, position; switch between active players
- [ ] 2b `ui/views/mediaView.js` — album art, title/artist, play/pause/next/prev, progress bar

## Step 3 — Volume and brightness OSD
- [~] Blocked: needs a decision on replacing GNOME's OSD vs only restyling it (see CLAUDE.md "Open decisions")
- [ ] 3a `providers/osd.js` — intercept `Main.osdWindowManager`
- [ ] 3b `ui/views/osdView.js`

## Step 4 — Developer task alerts
- [ ] 4a `providers/tasks.js` — session D-Bus interface `Start/Progress/Finish`
- [ ] 4b `ui/views/taskView.js` — spinner + elapsed time, success/failure flash
- [ ] 4c `tools/shell-hook.sh` — bash/zsh hook calling `gdbus` for commands over the threshold
- [ ] 4d `island run <cmd>` wrapper

## Step 5 — OTP copy (GSConnect)
- [ ] 5a `providers/otp.js` — watch message tray for GSConnect notifications, extract code; quietly off if GSConnect missing
- [ ] 5b `ui/views/otpView.js` — show code, one-click copy, clear clipboard after timeout if unchanged

## How to test
`tests/nested/run.sh tests/nested/<test>.sh` starts a throwaway nested shell with temporary
XDG config/data/cache dirs (real settings untouched) and a scratch helper extension that turns on
unsafe mode so tests can use `org.gnome.Shell.Eval`.

## Needs manual check
Not verifiable from the automated nested session; none of these are marked as passed.
- [ ] Lock and unlock the screen (extension disabled/re-enabled) — no journal errors
- [ ] Fullscreen video hides the island (`trackFullscreen: true` is set, not observed)
- [ ] Looking Glass: no leftover actors/signals after disable (automated test only counts `di-island` actors in `uiGroup`)
- [ ] Expand/collapse animation looks smooth (280 ms ease-out-quad)
- [ ] Multi-monitor: island stays on primary, re-centers on monitor changes
- [ ] X11 session works

## Notes
- The nested log always shows one `JS ERROR: ... Error removing file /run/user/1000/gnome-shell-disable-extensions`. It comes from GNOME Shell 46's own startup code, not this extension.
