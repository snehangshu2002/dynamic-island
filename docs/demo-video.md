# Notchbar demo video: shot list

About 3–4 minutes. Record in your real GNOME 46 session (not nested), 1080p or higher, 60 fps if
your recorder supports it (Ctrl+Shift+Alt+R is GNOME's built-in recorder, 30 s limit; OBS or
Kooha for longer takes). Record each scene as its own clip and cut them together after.

## Before you hit record

- [ ] Clean wallpaper, no desktop icons, notifications cleared, Do Not Disturb **off**
- [ ] Settings → Island: style **macOS Notch**, animation **macOS Spring**, peek **on**, shelf **on**
- [ ] Extras: mascot on, idle layout mascot + date + time; clipboard history and notes on
- [ ] Shell hook sourced in your terminal; `island` on your `PATH`
- [ ] Spotify (or any player) open with a song that has colourful album art; a second player
      (Firefox YouTube tab) paused, for the player switch
- [ ] Phone paired in GSConnect with notification sync on; a second phone or a friend ready to
      text you a code
- [ ] A few files in Files ready to drag; take a screenshot (PrtSc → copy) for the paste demo
- [ ] Terminal with a large font (16 pt+) so commands are readable in the video

## Scene list

The two scenes that make this island different (**4** and **5**) go early, right after the hook.

| # | Scene | Length | What to do | What viewers see |
|---|---|---|---|---|
| 1 | Hook / idle | 10 s | Just move the mouse around the top of the screen | Mascot eyes follow the pointer, date + time in the notch |
| 2 | Morph teaser | 10 s | Quick cuts: play song → volume key → `island run sleep 3` | The island changing shape 3 times fast (use as intro) |
| 3 | Title card | 3 s | (edit) "Notchbar — a dynamic island for GNOME, built for developers" | |
| 4 | **Task alerts** | 35 s | In terminal: `sleep 12` → switch to another window and wait. Then `island run bash -c 'sleep 4; exit 1'`. Then `island run bash -c 'for i in 1 2 3 4 5; do island progress 0.$((i*2)); sleep 1; done'` | Spinner + timer after 10 s, click for the full command, green "Done" flash; red "Failed (exit 1)"; progress bar |
| 5 | **Phone OTP** | 25 s | Have someone text you: *"Your verification code is 482913. Do not share it."* Click the code, paste into a browser login field (Ctrl+V) | Code appears on the island → one click copies → pasted. Mention: cleared from clipboard after 60 s, never stored |
| 6 | Now playing | 30 s | Play a song. Click the pill. Seek on the progress bar, hit next. Switch player button. Scroll on the island for volume | Album art + equalizer, expanded card with colour glow, auto-open on track change |
| 7 | Volume & brightness OSD | 15 s | Press volume keys, mute, brightness keys (and keyboard backlight if you have it). Turn volume past 100% if over-amplification is on | Level bar inside the island instead of GNOME's centre pop-up; orange above 100% |
| 8 | System alerts | 20 s | Caps Lock on/off, toggle DND, plug/unplug charger, plug in a USB stick, connect Bluetooth earbuds | Short alert for each one |
| 9 | Notification peek | 10 s | `notify-send "Build server" "Deploy to staging finished"` | Notification peeks out of the island instead of GNOME's banner |
| 10 | Dashboard | 40 s | Click the idle island. Scroll on the tab bar through: Calendar → System (open something heavy to make CPU graph move) → Notifications (dismiss one, Clear all, DND switch) → Timer (start a 1 min timer, close dashboard to show the ring) → Clipboard → Notes (type a line) | Each tab; the tray icons row |
| 11 | File Drop Shelf | 30 s | Drag 2–3 files from Files onto the notch → drop on panel. Ctrl+V your copied screenshot. Drag one file out into a chat/browser upload. Show **Send to Phone** | Files held in the notch and moved across workspaces |
| 12 | AI chat | 15 s | Super+I (or click the mascot), ask "explain git rebase in one line" | Gemini/ChatGPT popup from the island |
| 13 | Voice agent *(optional)* | 20 s | Super+Alt+Space, say "what's in my Downloads folder?" | Listening → thinking → reply spoken by Piper, steps shown on the island |
| 14 | Pin + split pill | 10 s | With music playing start `sleep 15`, right-click the island to pin | Two activities side by side in the split pill; pinning |
| 15 | Looks & settings | 25 s | Open prefs. Switch to Floating Pill, back to Notch. Change animation style (Bouncy, Fluid). Maximize a window to show the top bar turning black and fusing with the notch. Show the Desktop page | Customisation |
| 16 | Fullscreen | 5 s | Fullscreen a YouTube video | Island hides |
| 17 | Outro | 5 s | (edit) GitHub link, "GPL, no telemetry", install command | |

## Commands to keep in a text file for copy-paste

```bash
sleep 12
island run bash -c 'sleep 4; exit 1'
island run bash -c 'for i in 1 2 3 4 5; do island progress 0.$((i*2)); sleep 1; done'
notify-send "Build server" "Deploy to staging finished"
gnome-extensions prefs notchbar@snehangshu2002.github.io
```

## Tips

- Zoom in on the notch in editing (2–3×) for every scene; the island is small on a full-screen
  capture. Record at the highest resolution you can so the crop stays sharp.
- Turn on your recorder's cursor highlight so clicks are visible.
- Keep the OTP scene honest: a real code from a real SMS, no fake banking app on screen.
- For the OTP, `notify-send` won't trigger it: only notifications coming through GSConnect count.
- Record the voice agent scene only after `tools/voice-setup.sh` has run; skip it if not set up.
