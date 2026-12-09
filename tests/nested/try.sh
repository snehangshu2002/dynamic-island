#!/bin/bash
# Open a nested GNOME Shell window with this extension enabled, for trying it by hand.
# Uses throwaway config/data/cache dirs, so your real settings and extensions are untouched.
# Runs until you close the window (or press Ctrl-C here).
#
# To talk to the nested session from another terminal (shell hook, `island run`, gdbus),
# first run the `source …/env` line this script prints.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && pwd)
UUID=dynamic-island@snehangshu2002.github.io
T=$(mktemp -d "${TMPDIR:-/tmp}/di-try.XXXX")
mkdir -p "$T/config" "$T/data/gnome-shell/extensions" "$T/cache"
ln -s "$REPO" "$T/data/gnome-shell/extensions/$UUID"
export XDG_CONFIG_HOME=$T/config XDG_DATA_HOME=$T/data XDG_CACHE_HOME=$T/cache
export T UUID

exec dbus-run-session -- bash -c '
  gnome-shell --nested --wayland --wayland-display=di-try-$$ >"$T/shell.log" 2>&1 &
  SP=$!
  for i in $(seq 60); do
    gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell \
      -m org.freedesktop.DBus.Properties.Get org.gnome.Shell ShellVersion >/dev/null 2>&1 && break
    sleep 0.5
  done
  gnome-extensions enable "$UUID"
  printf "export DBUS_SESSION_BUS_ADDRESS=%q\n" "$DBUS_SESSION_BUS_ADDRESS" > "$T/env"
  echo
  echo "Nested GNOME Shell is running with the island enabled."
  echo "  Extension state: $(gnome-extensions info "$UUID" | sed -n "s/ *State: //p")"
  echo "  Log:             $T/shell.log"
  echo "  Other terminal:  source $T/env"
  echo "Close the nested window to stop."
  wait $SP
'
