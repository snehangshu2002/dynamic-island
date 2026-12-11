#!/usr/bin/env bash
# Walks through every big Notchbar feature, one scene at a time, for recording a demo video.
# Runs in your real session against the installed extension. Press Enter to start each scene.
#
#   tests/demo.sh        start at scene 1
#   tests/demo.sh 5      start at scene 5
#
# Scenes the shell won't let a script fake (volume keys, Caps Lock, clicks) print what to do.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
START=${1:-1}
BUS=io.github.snehangshu2002.DynamicIsland
GS=org.gnome.Shell.Extensions.GSConnect
UUID=notchbar@snehangshu2002.github.io

b=$'\e[1m'; d=$'\e[2m'; g=$'\e[32m'; y=$'\e[33m'; r=$'\e[0m'
FAKE_PID=
DEMO_DIR=$(mktemp -d)
ORIG_BANNERS=$(gsettings get org.gnome.desktop.notifications show-banners)

cleanup() {
    [ -n "$FAKE_PID" ] && kill "$FAKE_PID" 2>/dev/null
    gsettings set org.gnome.desktop.notifications show-banners "$ORIG_BANNERS"
    for id in demo-build demo-fail demo-split; do task Finish "'$id'" 0 0; done
    rm -rf "$DEMO_DIR"
}
trap cleanup EXIT
trap 'exit 130' INT

task() {  # task <Start|Progress|Finish> <args...>
    gdbus call --session --timeout 2 --dest $BUS --object-path /io/github/snehangshu2002/DynamicIsland/Tasks \
        --method $BUS.Tasks."$1" -- "${@:2}" >/dev/null 2>&1
}
shelf_add() {  # shelf_add <uri>...
    local list; list=$(printf "'%s'," "$@"); list="[${list%,}]"
    gdbus call --session --timeout 2 --dest $BUS --object-path /io/github/snehangshu2002/DynamicIsland/Shelf \
        --method $BUS.Shelf.AddUris "$list" >/dev/null 2>&1
}
otp() { python3 "$HERE/nested/fake_notify.py" $GS "demo-otp-$RANDOM" "Messages" "$1"; }

N=0
scene() {  # scene <title> <what viewers should see>; returns 1 to skip
    N=$((N + 1))
    [ "$N" -lt "$START" ] && return 1
    printf '\n%s━━ Scene %d: %s ━━%s\n%s%s%s\n' "$b" "$N" "$1" "$r" "$d" "$2" "$r"
    read -rp "Press Enter to start (s to skip) " k
    [ "$k" = s ] && return 1
    return 0
}
you() { printf '%s👉 %s%s\n' "$y" "$1" "$r"; }
done_() { read -rp "${g}✓ When done, press Enter for the next scene${r} "; }

if ! gnome-extensions info $UUID 2>/dev/null | grep -q 'State: ACTIVE'; then
    echo "Notchbar isn't active. Enable it first: gnome-extensions enable $UUID"; exit 1
fi
echo "${b}Notchbar demo${r}: 17 scenes. Ctrl+C stops; DND and test tasks are put back."

# ── 1 ──
if scene "Idle pill + mascot" "Date, time and the pixel mascot whose eyes follow your pointer."; then
    you "Move the mouse slowly left and right under the notch for ~10 s."
    done_
fi

# ── 2 ──
if scene "Task running → success" "Spinner + timer, a progress bar, then a green 'Done in 2:05'."; then
    task Start "'demo-build'" "'npm run build'"
    you "Click the pill now to show the full command."
    for f in 0.1 0.25 0.4 0.55 0.7 0.85 1.0; do sleep 1.2; task Progress "'demo-build'" "$f"; done
    sleep 1; task Finish "'demo-build'" 0 125
    done_
fi

# ── 3 ──
if scene "Task failure" "A red 'Failed (exit 1) after 1:02' flash."; then
    task Start "'demo-fail'" "'pytest tests/'"; sleep 4
    task Finish "'demo-fail'" 1 62
    done_
fi

# ── 4 ──
if scene "Real shell hook" "A real command over 10 s shows up by itself, no wrapper."; then
    you "In a terminal that sources tools/shell-hook.sh run:  sleep 12"
    you "Switch to another window while it runs; the island still shows it."
    done_
fi

# ── 5 ──
if scene "Phone OTP" "Code appears on the island; one click copies it."; then
    otp "AX-HDFCBK: 482913 is your OTP for login. Do not share it." \
        || echo "Couldn't post the notification; is GSConnect installed?"
    you "Click the code, then Ctrl+V into a text field to show it was copied."
    echo "${d}(Uses GSConnect's notification path. For the real thing, text your phone a code.)${r}"
    done_
fi

# ── 6 ──
if scene "Now playing" "Album art + equalizer; click for the card, glow, seek, next."; then
    if playerctl -l 2>/dev/null | grep -q .; then
        playerctl play
    else
        echo "${d}No media player open; starting a fake one. Open Spotify for real album art.${r}"
        python3 "$HERE/nested/fake_mpris.py" demo "Demo Track" Playing >/dev/null 2>&1 &
        FAKE_PID=$!; sleep 1
    fi
    you "Click the pill to open the card. Drag the progress bar, press next/prev."
    you "Scroll on the island to change the volume."
    read -rp "Press Enter to skip to the next track (auto-opens the card) "
    playerctl next 2>/dev/null
    done_
fi

# ── 7 ──
if scene "Volume & brightness" "Level bar inside the island instead of GNOME's centre pop-up."; then
    you "Press volume up/down, mute, then brightness up/down (and keyboard backlight if you have it)."
    done_
fi

# ── 8 ──
if scene "Do Not Disturb alert" "DND on, then off, shown in the island."; then
    gsettings set org.gnome.desktop.notifications show-banners false; sleep 3
    gsettings set org.gnome.desktop.notifications show-banners true; sleep 2
    done_
fi

# ── 9 ──
if scene "Other system alerts" "Caps Lock, charger, USB, Bluetooth."; then
    you "Press Caps Lock (twice). Plug/unplug the charger. Insert a USB stick. Connect Bluetooth earbuds."
    done_
fi

# ── 10 ──
if scene "Notification peek" "A new notification peeks out of the island."; then
    gsettings set org.gnome.desktop.notifications show-banners true
    notify-send -a "Build server" "Deploy finished" "staging is live: v2.4.1"
    sleep 4
    notify-send -a "Calendar" "Standup in 5 minutes" "Daily sync · Meet"
    done_
fi

# ── 11 ──
if scene "Split pill" "Music and a running task side by side."; then
    playerctl play 2>/dev/null
    task Start "'demo-split'" "'cargo build --release'"
    you "Right-click the island to pin it open, right-click again to unpin."
    sleep 8; task Finish "'demo-split'" 0 48
    done_
fi

# ── 12 ──
if scene "Dashboard" "Calendar, System, Notifications, Timer, Clipboard, Notes."; then
    notify-send -a "GitHub" "PR #42 approved" "Ready to merge"
    you "Click the idle island. Scroll on the tab bar through every tab."
    you "System: open something heavy so the CPU graph moves. Notifications: dismiss one, Clear all."
    you "Timer: start a 1 min timer, close the dashboard to show the ring. Notes: type a line."
    done_
fi

# ── 13 ──
if scene "File Drop Shelf" "Files held in the notch, then dragged out anywhere."; then
    printf 'Q4 numbers\n' > "$DEMO_DIR/report.txt"
    printf '# Notes\n' > "$DEMO_DIR/notes.md"
    shelf_add "file://$DEMO_DIR/report.txt" "file://$DEMO_DIR/notes.md"
    you "Open the dashboard → Shelf: two files are already there."
    you "Drag a file from Files onto the notch. Copy a screenshot (PrtSc) and Ctrl+V it in the Shelf."
    you "Drag a row out into a browser/chat. Show Copy All and Send to Phone."
    done_
fi

# ── 14 ──
if scene "AI chat" "Gemini/ChatGPT pops out of the island."; then
    you "Press Super+I (or click the mascot). Ask: explain git rebase in one line"
    done_
fi

# ── 15 ──
if scene "Voice agent (optional)" "Listening → thinking → spoken reply."; then
    you "Press Super+Alt+Space and say: what's in my Downloads folder?"
    echo "${d}(Needs tools/voice-setup.sh and Voice agent on in Extras. Press s next time to skip.)${r}"
    done_
fi

# ── 16 ──
if scene "Looks & settings" "Notch vs pill, animation styles, top bar fusing with the notch."; then
    gnome-extensions prefs $UUID &
    you "Switch Island style to Floating Pill and back. Try Bouncy and Fluid animation."
    you "Maximize a window: the top bar turns black and fuses with the notch. Show the Desktop page."
    done_
fi

# ── 17 ──
if scene "Fullscreen" "The island hides for fullscreen video."; then
    you "Fullscreen a YouTube video (F), then leave fullscreen."
    done_
fi

echo "${b}${g}All scenes done. 🎬${r}"
