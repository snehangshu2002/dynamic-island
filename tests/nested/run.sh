#!/bin/bash
# Runs a test body inside a throwaway headless GNOME Shell (46) session.
# Config/data/cache dirs are temporary, so the real session's settings are never touched.
# Usage: tests/nested/run.sh tests/nested/t_shell.sh
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
UUID=notchbar@snehangshu2002.github.io
T=$(mktemp -d "${TMPDIR:-/tmp}/di-nested.XXXX")
mkdir -p "$T/config" "$T/data/gnome-shell/extensions" "$T/cache"
ln -s "$REPO" "$T/data/gnome-shell/extensions/$UUID"
ln -s "$HERE/helper@di-test" "$T/data/gnome-shell/extensions/helper@di-test"
export XDG_CONFIG_HOME=$T/config XDG_DATA_HOME=$T/data XDG_CACHE_HOME=$T/cache
export BODY=$(realpath "$1") LOG=$T/shell.log T HERE UUID
# All-monitor level OSD for test bodies: GNOME 51 has showAll(icon, label, level, max);
# GNOME 46 has show(monitorIndex, icon, label, level, max) with -1 for all monitors.
export OSD='((...a) => Main.osdWindowManager.showAll ? Main.osdWindowManager.showAll(...a) : Main.osdWindowManager.show(-1, ...a))'

echo "TMP=$T"
timeout "${DI_TIMEOUT:-150}" dbus-run-session -- bash -c '
  # Headless, not --nested: a nested shell is a window in the host session, and closing it
  # crashed the host gnome-shell (Clutter destroy_all_children assertion) with window-effect
  # extensions enabled. A headless shell never touches the host compositor.
  # Container runs test newer shells than metadata.json lists; let them load anyway.
  [ "${DI_NO_VERSION_CHECK:-}" = 1 ] && gsettings set org.gnome.shell disable-extension-version-validation true
  gnome-shell --headless --virtual-monitor 1920x1080 --wayland --wayland-display=di-nested-$$ >"$LOG" 2>&1 &
  SP=$!
  for i in $(seq 60); do
    gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.freedesktop.DBus.Properties.Get org.gnome.Shell ShellVersion >/dev/null 2>&1 && break
    sleep 0.5
  done
  sleep 2
  gnome-extensions enable helper@di-test; sleep 1
  # GNOME 47+ inhibits animations on software rendering (the container has no GPU); a real
  # desktop animates, so the container runner asks for them back.
  [ "${DI_FORCE_ANIMATIONS:-}" = 1 ] && gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "const s=imports.gi.St.Settings.get(); if (!s.enable_animations) s.uninhibit_animations()" >/dev/null
  # The pointer starts at (0,0), inside the hot corner; GNOME 51 keeps virtual absolute moves
  # behind the hot-corner barrier, so start tests from the screen centre like a real mouse.
  gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "(imports.gi.Clutter.get_default_backend?.() ?? global.stage.context.get_backend()).get_default_seat().warp_pointer(960, 540)" >/dev/null
  ev() { gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "$1"; }
  wait_active() { for i in $(seq 20); do gnome-extensions info $UUID | grep -q ACTIVE && return; sleep 0.5; done; echo "NOT ACTIVE"; }
  export -f ev wait_active
  source "$BODY"
  kill $SP; wait $SP
' 2>"$T/session.err"
echo "=== extension-related log lines ==="
grep -n -i -E "dynamic-island|notchbar@|JS ERROR|JS WARNING|Exception|TypeError|ReferenceError" "$LOG" | head -80
