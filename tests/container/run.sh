#!/bin/bash
# Runs headless test bodies inside a Fedora container, for GNOME versions this machine lacks.
# Fedora 41 = GNOME 47, 42 = 48, 45 = 51.
# Usage: tests/container/run.sh 45 tests/nested/t_shell.sh [more tests...]
#        tests/container/run.sh 45 all
set -u
# GNOME 49+ needs a system bus with logind to start, so the container runs its own.
FEDORA=$1; shift
REPO=$(cd "$(dirname "$0")/../.." && pwd)
IMAGE=notchbar-test:$FEDORA
podman image exists "$IMAGE" || podman build --build-arg FEDORA="$FEDORA" -t "$IMAGE" "$REPO/tests/container" || exit 1
if [ "${1:-}" = all ]; then set -- $(cd "$REPO" && ls tests/nested/t_*.sh); fi
# One test at a time, never in parallel (see tests/nested/run.sh).
for t in "$@"; do
    echo "################ $t (fedora $FEDORA)"
    podman run --rm -v "$REPO":/src:ro,Z -e DI_NO_VERSION_CHECK=1 -e DI_FORCE_ANIMATIONS=1 -e FEDORA="$FEDORA" -e DI_TIMEOUT="${DI_TIMEOUT:-150}" \
        -e XDG_RUNTIME_DIR=/tmp/xdg -w /src "$IMAGE" \
        bash -c 'mkdir -p -m 700 /tmp/xdg /run/dbus /run/systemd; mkdir -p -m 1777 /tmp/.X11-unix; dbus-uuidgen --ensure; dbus-daemon --system --fork; /usr/lib/systemd/systemd-logind >/dev/null 2>&1 & sleep 1; case $FEDORA in 41|42) export PATH=/src/tests/container/bin:$PATH ;; esac; tests/nested/run.sh "$0"' "$t"
done
