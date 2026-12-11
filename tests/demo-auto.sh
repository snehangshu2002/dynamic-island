#!/usr/bin/env bash
# Plays every big Notchbar feature back to back with fixed timings, no Enter needed.
# Start your screen recorder, then run:  tests/demo-auto.sh
# Scenes a script can't trigger (volume keys, Caps Lock, clicks) show a countdown telling you
# what to do. Scene start times are written to ~/Videos/notchbar-demo-timeline.txt for the
# voice-over.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
BUS=io.github.snehangshu2002.DynamicIsland
GS=org.gnome.Shell.Extensions.GSConnect
UUID=notchbar@snehangshu2002.github.io
TIMELINE=~/Videos/notchbar-demo-timeline.txt
mkdir -p ~/Videos

b=$'\e[1m'; y=$'\e[33m'; g=$'\e[32m'; r=$'\e[0m'
FAKE_PID=
DEMO_DIR=$(mktemp -d)
ORIG_BANNERS=$(gsettings get org.gnome.desktop.notifications show-banners)

task() {
    gdbus call --session --timeout 2 --dest $BUS --object-path /io/github/snehangshu2002/DynamicIsland/Tasks \
        --method $BUS.Tasks."$1" -- "${@:2}" >/dev/null 2>&1
}
cleanup() {
    [ -n "$FAKE_PID" ] && kill "$FAKE_PID" 2>/dev/null
    gsettings set org.gnome.desktop.notifications show-banners "$ORIG_BANNERS"
    for id in d-run d-build d-fail d-split; do task Finish "'$id'" 0 0; done
    rm -rf "$DEMO_DIR"
}
trap cleanup EXIT
trap 'exit 130' INT

T0=0; N=0
scene() {  # scene <title>
    N=$((N + 1))
    local t=$(( $(date +%s) - T0 ))
    printf '%02d:%02d  Scene %d: %s\n' $((t / 60)) $((t % 60)) "$N" "$1" >> "$TIMELINE"
    printf '\n%s━━ [%02d:%02d] Scene %d: %s ━━%s\n' "$b" $((t / 60)) $((t % 60)) "$N" "$1" "$r"
}
do_now() {  # do_now <seconds> <instruction>: countdown while you do it by hand
    printf '%s👉 %s%s\n' "$y" "$2" "$r"
    for ((s = $1; s > 0; s--)); do printf '\r   %2ds left ' "$s"; sleep 1; done; printf '\r            \r'
}
say() { printf '   %s\n' "$1"; }

if ! gnome-extensions info $UUID 2>/dev/null | grep -q 'State: ACTIVE'; then
    echo "Notchbar isn't active. Enable it first: gnome-extensions enable $UUID"; exit 1
fi
command -v playerctl >/dev/null || echo "(playerctl not found: media scenes will be skipped)"

echo "${b}Notchbar auto demo${r} (~4 min). Start your recorder now."
for s in 5 4 3 2 1; do printf '\r   starting in %d ' "$s"; sleep 1; done; echo
T0=$(date +%s)
echo "Notchbar demo timeline ($(date '+%F %T'))" > "$TIMELINE"

# ── Idle ──
scene "Idle pill + mascot"
do_now 8 "Move the mouse slowly under the notch: the mascot's eyes follow it."

# ── Task: progress bar (real command through the island helper) ──
scene "Task alert: progress bar"
say "island run → spinner, timer, progress bar, then green Done"
"$HERE/../tools/island" run bash -c "for p in 0.1 0.2 0.3 0.4 0.5 0.6 0.7 0.8 0.9 1; do '$HERE/../tools/island' progress \$p; sleep 1.2; done"
sleep 4

# ── Task: spinner + click for details ──
scene "Task alert: running build"
task Start "'d-build'" "'npm run build'"
do_now 7 "Click the pill to show the full command, then click again to close."
task Finish "'d-build'" 0 125   # reported as 2:05 so the flash reads like a real build
sleep 4

# ── Task: failure ──
scene "Task alert: failure"
task Start "'d-fail'" "'pytest tests/'"
sleep 4
task Finish "'d-fail'" 1 62
sleep 5

# ── OTP ──
scene "Phone OTP copy"
python3 "$HERE/nested/fake_notify.py" $GS "d-otp-$RANDOM" Messages \
    "AX-HDFCBK: 482913 is your OTP for login. Do not share it." || say "(OTP notification failed: GSConnect installed?)"
do_now 10 "Click the code to copy it, then Ctrl+V somewhere to show it was copied."

# ── Media ──
if command -v playerctl >/dev/null; then
    scene "Now playing"
    if ! playerctl -l 2>/dev/null | grep -q .; then
        python3 "$HERE/nested/fake_mpris.py" demo "Demo Track" Playing >/dev/null 2>&1 &
        FAKE_PID=$!; sleep 1
    fi
    playerctl play 2>/dev/null
    do_now 10 "Click the pill to open the media card. Drag the progress bar."
    playerctl next 2>/dev/null
    say "next track → card opens by itself"
    sleep 5
    do_now 6 "Scroll on the island to change the volume."
fi

# ── Volume / brightness ──
scene "Volume and brightness"
do_now 10 "Press volume up/down, mute, then brightness up/down."

# ── System alerts ──
scene "System alerts: Do Not Disturb"
gsettings set org.gnome.desktop.notifications show-banners false; sleep 3
gsettings set org.gnome.desktop.notifications show-banners true; sleep 3

scene "System alerts: Caps Lock / USB / Bluetooth"
do_now 10 "Press Caps Lock twice. Plug in a USB stick or connect Bluetooth if you have them handy."

# ── Notification peek ──
scene "Notification peek"
notify-send -a "Build server" "Deploy finished" "staging is live: v2.4.1"; sleep 5
notify-send -a "Calendar" "Standup in 5 minutes" "Daily sync · Meet"; sleep 5

# ── Split pill ──
scene "Split pill: music + task"
playerctl play 2>/dev/null
task Start "'d-split'" "'cargo build --release'"
do_now 8 "Right-click the island to pin it, right-click again to unpin."
task Finish "'d-split'" 0 48
sleep 4

# ── Dashboard ──
scene "Dashboard"
notify-send -a "GitHub" "PR #42 approved" "Ready to merge"
do_now 25 "Click the idle island. Scroll the tabs: Calendar → System → Notifications → Timer → Clipboard → Notes."

# ── Shelf ──
scene "File Drop Shelf"
printf 'Q4 numbers\n' > "$DEMO_DIR/report.txt"
printf '# Notes\n' > "$DEMO_DIR/notes.md"
gdbus call --session --timeout 2 --dest $BUS --object-path /io/github/snehangshu2002/DynamicIsland/Shelf \
    --method $BUS.Shelf.AddUris "['file://$DEMO_DIR/report.txt', 'file://$DEMO_DIR/notes.md']" >/dev/null 2>&1
do_now 20 "Open the Shelf tab (2 files added). Drag a file from Files onto the notch, then drag one out."

# ── AI chat ──
scene "AI chat"
do_now 12 "Press Super+I (or click the mascot). Ask: explain git rebase in one line"

# ── Settings ──
scene "Looks and settings"
gnome-extensions prefs $UUID >/dev/null 2>&1 &
do_now 20 "Switch Floating Pill ↔ Notch, try Bouncy/Fluid animation, maximize a window to show the black top bar."

# ── Fullscreen ──
scene "Fullscreen hides the island"
do_now 8 "Fullscreen a video (F), then leave fullscreen."

scene "End"
playerctl pause 2>/dev/null
echo "${b}${g}Done. Stop the recorder. 🎬${r}"
echo "Timeline saved to $TIMELINE"
