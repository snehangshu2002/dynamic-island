# Notchbar demo: voice-over script

Timed to `2026-12-11 11-49-31.mp4` (2:21). Read the **bold** lines; the rest is what's on screen.
Speak at a relaxed pace, about 2–3 words per second.

| Time | On screen | Say |
|---|---|---|
| 0:00 | OBS, then the desktop | **This is Notchbar: a dynamic island for GNOME, built for developers.** |
| 0:04 | Idle pill at the top | **When nothing's happening, it's just a small notch with the date, time, and a little mascot that watches your cursor.** |
| 0:06 | Dashboard → Calendar | **Click it, and it opens a dashboard. Calendar, clock, and the weather.** |
| 0:08 | System tab | **The System tab is a mini system monitor: CPU, every core, RAM, disk, network, and your top processes.** |
| 0:12 | Notifications tab | **All your notifications, with Do Not Disturb and Clear all.** |
| 0:14 | Timer tab, timer starts | **A timer with presets and Pomodoro. Start it, and the countdown lives in the island.** |
| 0:20 | Shelf, Clipboard | **A file shelf, and clipboard history.** |
| 0:24 | Notes, typing | **And a quick scratchpad for notes. It saves on its own.** |
| 0:34 | Files open, dragging a file | **Now the Shelf. Drag any file onto the notch…** |
| 0:40 | File lands in the Shelf | **…and it's parked there. Switch apps, switch workspaces…** |
| 0:44 | Dragging it out into the browser | **…then drag it out wherever you need it. You can also paste screenshots or send files straight to your phone.** |
| 0:50 | Media card with album art | **Play some music, and the island becomes your player: album art, a live equalizer, seek bar, and controls. It works with Spotify, YouTube, any player.** |
| 1:00 | Caps Lock off / on | **Small things show up too, like Caps Lock…** |
| 1:04 | Volume 28% | **…volume…** |
| 1:06 | Brightness 65–70% | **…and brightness. No more GNOME pop-up in the middle of your screen.** |
| 1:12 | Extension Manager, Notchbar toggle | **Everything is configurable.** |
| 1:16 | Settings → Island | **Notch or floating pill, which monitor it's on, six animation styles, and the dashboard size.** |
| 1:28 | Extras → Mascot | **You can pick the mascot's shape and colour…** |
| 1:42 | Pill shows time + CPU + RAM, then time only | **…and what the idle island shows: date and time, CPU and RAM, or just the clock.** |
| 1:52 | Desktop page, Quick Settings menu | **There's a Desktop page with optional shell tweaks, and even Quick Settings styled to match the island.** |
| 2:02 | Dashboard: Notifications with GSConnect OTP | **And here's the part I built it for: when your phone gets a one-time code through GSConnect, it appears right in the island. One click copies it, and it's wiped from the clipboard after a minute.** |
| 2:08 | Shelf, Clipboard | **Your shelf and clipboard are always one click away.** |
| 2:12 | Bluetooth "Toad 8" disconnected → connected | **Bluetooth devices connecting, USB drives, the charger: all shown in the island.** |
| 2:16 | Desktop, end | **The other thing it does: developer task alerts. Run a long build or a training script, and the island shows a spinner and a timer. When it's done, it flashes green, or red with the exit code. So you never have to keep checking the terminal.** |
| 2:21 | (end) | **Notchbar. Free, open source, no telemetry. Link's in the description.** |

## Extra 30-second clip (task alert + OTP)

Insert before the ending. Record with these two commands, the second one started at about 0:15:

```bash
island run bash -c 'for i in $(seq 1 10); do island progress 0.$i; sleep 1.2; done; island progress 1'
```

```bash
python3 "/home/snehangshu/storage/Dynamic island/tests/nested/fake_notify.py" org.gnome.Shell.Extensions.GSConnect demo-otp Messages "AX-HDFCBK: 482913 is your OTP for login. Do not share it."
```

| Time | On screen | Say |
|---|---|---|
| 0:00 | Command typed in the terminal | **Here's what I built it for. I start a long job in the terminal…** |
| 0:03 | Spinner, timer and progress bar in the island | **…and the island picks it up: a spinner, a running timer, even a progress bar.** |
| 0:08 | Switch to another window, bar still filling | **I can switch to anything else and still see how far it's got.** |
| 0:12 | Green "Done" flash | **Done. Green if it worked, red with the exit code if it didn't.** |
| 0:15 | OTP command; code appears in the island | **Second: one-time codes. A code arrives on my phone, and it shows up right here.** |
| 0:21 | Click the code, paste it into a field | **One click copies it. No unlocking the phone, no typing.** |
| 0:26 | Field filled | **And after a minute, it's cleared from the clipboard. Codes are never saved.** |
