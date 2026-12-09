# Media polish: 5 s peek on track change (not on start, not when paused, not for rapid changes)
# and accent tint from local cover art (cleared without art, no stale tint).
# islandExpanded is informational: it only follows the peek once extension.js passes `relayout`.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj; const v=e._views?.media;'
state="$X JSON.stringify({title:v._title.text, peek:v.autoExpand, tint:v.actor.style ?? null, islandExpanded:e._island.expanded})"
ART=$T/art; mkdir -p $ART
python3 - "$ART" <<'EOF'
import sys
from gi.repository import GdkPixbuf
d = sys.argv[1]
# Tracks 1 and 6 red, 2 blue, others no art. A white border checks that white is ignored.
for n, rgb in ((1, 0xd02020ff), (2, 0x2040d0ff), (6, 0xd02020ff)):
    p = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, True, 8, 64, 64)
    p.fill(0xffffffff)
    inner = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, True, 8, 48, 48)
    inner.fill(rgb)
    inner.copy_area(0, 0, 48, 48, p, 8, 8)
    p.savev(f"{d}/track{n}.png", "png", [], [])
EOF
next() { gdbus call --session -d org.mpris.MediaPlayer2.alpha -o /org/mpris/MediaPlayer2 -m org.mpris.MediaPlayer2.Player.Next >/dev/null; }
playpause() { gdbus call --session -d org.mpris.MediaPlayer2.alpha -o /org/mpris/MediaPlayer2 -m org.mpris.MediaPlayer2.Player.PlayPause >/dev/null; }

gnome-extensions enable $U; wait_active; sleep 1
FAKE_ART_DIR=$ART python3 "$HERE/fake_mpris.py" alpha "Song" Playing > $T/alpha.log 2>&1 & A=$!
# Python + MPRIS discovery can take a few seconds; wait for the first update.
for i in $(seq 20); do ev "$X v._title.text" | grep -q "Song 1" && break; sleep 0.3; done; sleep 0.5
echo "-- player appears with red art: no peek, red tint"; ev "$state"
sleep 3; next; sleep 0.7; echo "-- track 2 (blue art): peek, blue tint"; ev "$state"
sleep 5; echo "-- 5 s later: peek over"; ev "$state"
next; sleep 0.7; echo "-- track 3 (no art): peek, tint cleared"; ev "$state"
next; sleep 0.7; echo "-- track 4 < 3 s later: rapid change, peek cancelled"; ev "$state"
sleep 3.5; playpause; sleep 0.5; next; sleep 0.7; echo "-- track 5 while paused: no peek"; ev "$state"
playpause; sleep 3.5
echo "-- track 6 (red) then 7 (no art) back to back: no stale red tint"
next; next; sleep 1.5; ev "$state"
sleep 3.5; next; sleep 0.5; echo "-- track 8: peek pending, then disable/enable"; ev "$state"
gnome-extensions disable $U; sleep 0.5
ev 'JSON.stringify(Main.layoutManager.uiGroup.get_children().filter(a => a.style_class === "di-island").length)'
sleep 5; gnome-extensions enable $U; wait_active; sleep 1.5
echo "-- re-enabled while playing: no peek on start"; ev "$state"
kill $A
