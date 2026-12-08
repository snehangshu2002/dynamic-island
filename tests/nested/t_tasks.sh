# Tasks D-Bus service: threshold, progress, success/failure flash, short tasks ignored, cleanup.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj;'
call() { gdbus call --session -d io.github.snehangshu2002.DynamicIsland -o /io/github/snehangshu2002/DynamicIsland/Tasks -m io.github.snehangshu2002.DynamicIsland.Tasks.$1 "${@:2}"; }
tasks="$X JSON.stringify(e._queue.all.filter(a=>a.source==='tasks').map(a=>[a.id, a.priority, a.data.state, a.data.command, a.data.progress ?? null, a.data.exitCode ?? null, a.data.durationSec ?? null, a.sticky]))"
gnome-extensions enable $U; wait_active; sleep 1
ev "$X e._settings.set_int('task-threshold-sec', 1); 'threshold=1s'"
echo "-- bus name owned"; gdbus call --session -d org.freedesktop.DBus -o /org/freedesktop/DBus -m org.freedesktop.DBus.NameHasOwner io.github.snehangshu2002.DynamicIsland
echo "-- start: hidden before threshold"; call Start t1 "make -j8 build"; ev "$tasks"
sleep 1.4; echo "-- after threshold: running"; ev "$tasks"
echo "-- progress 0.42"; call Progress t1 0.42; ev "$tasks"
echo "-- finish ok after 2.5s"; call Finish t1 0 2.5; ev "$tasks"
sleep 4.5; echo "-- success flash gone after 4s"; ev "$tasks"
echo "-- short task (0.2s) ignored"; call Start t2 "ls"; call Finish t2 0 0.2; sleep 1.3; ev "$tasks"
echo "-- failure"; call Start t3 "pytest"; sleep 1.3; call Finish t3 2 1.3; ev "$tasks"
echo "-- unknown id / bad input are harmless"; call Progress nope 0.5; call Finish nope 1 9; call Start "" "x"; call Progress t3 nan 2>&1 | head -1; ev "$tasks"
echo "-- long command truncated"; call Start t4 "$(printf 'x%.0s' $(seq 300))"; sleep 1.3; ev "$X String(e._queue.all.find(a=>a.id==='task:t4').data.command.length)"
echo "-- via org.gnome.Shell too"; gdbus call --session -d org.gnome.Shell -o /io/github/snehangshu2002/DynamicIsland/Tasks -m io.github.snehangshu2002.DynamicIsland.Tasks.Start t5 "via-shell"; sleep 1.3; ev "$X String(!!e._queue.all.find(a=>a.id==='task:t5'))"
echo "-- media still shown while task has no view"
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 1.5; ev "$X JSON.stringify([e._queue.current.id, e._displayed().id, e._island._content.get_child()?.style_class])"; kill $A
echo "-- disable with pending timer + running tasks"; call Start t6 "pending"; gnome-extensions disable $U; sleep 1.5
gdbus call --session -d org.freedesktop.DBus -o /org/freedesktop/DBus -m org.freedesktop.DBus.NameHasOwner io.github.snehangshu2002.DynamicIsland
call Start t7 x 2>&1 | head -1
gnome-extensions enable $U; wait_active; sleep 0.5; ev "$tasks"; call Start t8 "again"; sleep 1.3; ev "$tasks"
