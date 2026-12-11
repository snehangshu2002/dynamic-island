# Island polish: split pill, spring morph and grow/shrink timing, nudge, animation style, screenshot hide,
# hover expand + pin, idle click-through, auto-hide when idle.
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const i=e._island; const s=i?._split; const Gio=imports.gi.Gio;'
call() { gdbus call --session -d io.github.snehangshu2002.DynamicIsland -o /io/github/snehangshu2002/DynamicIsland/Tasks -m io.github.snehangshu2002.DynamicIsland.Tasks.$1 "${@:2}" >/dev/null; }
state="$X const mon=Main.layoutManager.primaryMonitor; const right=s.shown ? s.x+s.width : i.x+i.width; JSON.stringify({main:e._displayed()?.view ?? null, sec:e._secondaryView ? Object.keys(e._views).find(k=>e._views[k]===e._secondaryView) : null, exp:i.expanded, w:Math.round(i.width), splitShown:s.shown, splitW:Math.round(s.width), gap:s.shown ? Math.round(s.x-(i.x+i.width)) : null, centred:Math.abs((i.x - mon.x) - (mon.x+mon.width-right)) <= 2, reactive:i.reactive, op:i.opacity, pinned:e._pinned})"
count='JSON.stringify(Main.layoutManager.uiGroup.get_children().filter(a => a.style_class === "di-island" || a.style_class === "di-island di-island-secondary").length)'
gnome-extensions enable $U; wait_active; sleep 1
ev "$X e._settings.set_int('task-threshold-sec', 1); 'ok'"

echo "-- 9: idle island passes clicks through"; ev "$state"

echo "-- 1: notch mode keeps a single surface (no split pill); pill mode shows 34x34 circular badge with 8px gap"
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 6.5; ev "$state"
call Start t1 "cargo build"; sleep 1.2
echo "notch mode (expect splitShown:false):"; ev "$state"
ev "$X e._settings.set_string('island-style', 'pill'); 'ok'" >/dev/null; sleep 0.5
echo "pill mode collapsed (expect splitShown:true, splitW:34, gap:8):"; ev "$state"
echo "spring style (default): the split reserve springs to gap+34 and settles"; ev "$X JSON.stringify({style: e._settings.get_string('animation-style'), reserve: i._morph.state.reserve, settled: i._morph.settled, r: i.style})"
ev "$X JSON.stringify({secHoldsMediaBadge: i.secondaryContent === e._views.media.badgeActor, mainHoldsTask: i.content === e._views.task.compactActor})"
echo "-- 1: OSD expanded on top -> split pill hides immediately"
ev "$X Main.osdWindowManager.show(-1, new Gio.ThemedIcon({name:'audio-volume-medium-symbolic'}), null, 0.5, 1); 'ok'"; sleep 0.6
ev "$state"
sleep 2; echo "-- OSD gone: task back in main, media badge back in split"; ev "$state"

echo "-- 2: spring (default): open/close retarget springs, no width transition"
ev "$X e._onIslandClicked(null); JSON.stringify({widthTransition: Boolean(i.get_transition('width')), running: i._morph.running, w: i._morph.state.w})"
sleep 0.15; ev "$state"; sleep 1; ev "$state"
ev "$X e._onIslandClicked(null); 'ok'" >/dev/null; sleep 1; ev "$state"
echo "-- 2+4: grow faster than shrink (default style, set explicitly), then snappy"
ev "$X e._settings.set_string('animation-style','default'); e._onIslandClicked(null); JSON.stringify([i.get_transition('width')?.duration ?? null, i.get_transition('width')?.progress_mode ?? null])"
sleep 0.6; ev "$X e._onIslandClicked(null); JSON.stringify([i.get_transition('width')?.duration ?? null])"
sleep 0.6; ev "$X e._settings.set_string('animation-style','snappy'); e._onIslandClicked(null); JSON.stringify([i.get_transition('width')?.duration ?? null])"
sleep 0.5; ev "$X e._onIslandClicked(null); e._settings.set_string('animation-style','default'); 'ok'"; sleep 0.5

echo "-- 3: nudge when a new activity takes over"
call Finish t1 0 5; sleep 0.05; ev "$X JSON.stringify([e._displayed()?.view, Math.round(i.translation_y*10)/10, Boolean(i.get_transition('translation-y'))])"
sleep 0.6; ev "$X JSON.stringify(i.translation_y)"
ev "$X e._settings.reset('animation-style'); 'ok'" >/dev/null
echo "-- 3: spring nudge kicks the width spring instead of the hop"
ev "$X i.nudge(); JSON.stringify({vel: i._morph.state.w.vel, hop: Boolean(i.get_transition('translation-y'))})"
sleep 4; echo "-- task flash over: media alone"; ev "$state"

echo "-- 8: expand on hover, collapse shortly after leave"
ev "$X e._settings.set_boolean('expand-on-hover', true); i.hover = true; 'ok'"; sleep 0.5; ev "$state"
ev "$X i.hover = false; 'ok'"; sleep 0.1; ev "$X JSON.stringify(i.expanded)"; sleep 0.5; ev "$state"
ev "$X e._settings.set_boolean('expand-on-hover', false); 'ok'"
echo "-- 8: right-click pins open; left-click and leave don't close it; right-click unpins"
pin="$X e._onIslandClicked({get_button: () => 3}); 'ok'"
ev "$pin"; sleep 0.5; ev "$state"; ev "$X e._onIslandClicked({get_button: () => 1}); i.hover=false; 'ok'"; sleep 0.5; ev "$X JSON.stringify(i.expanded)"
ev "$pin"; sleep 0.5; ev "$state"
echo "-- 8: pin is dropped when the island goes idle"
ev "$pin"; kill $A; sleep 2; ev "$state"

echo "-- 10: auto-hide when idle"
ev "$X e._settings.set_boolean('auto-hide-idle', true); 'ok'"; sleep 0.5; ev "$state"
ev "$X Main.osdWindowManager.show(-1, new Gio.ThemedIcon({name:'audio-volume-medium-symbolic'}), null, 0.4, 1); 'ok'"; sleep 0.5; ev "$state"
sleep 2; ev "$state"; ev "$X e._settings.set_boolean('auto-hide-idle', false); 'ok'"; sleep 0.5; ev "$state"

echo "-- 7: screenshot UI hides the island and the split pill; OSD goes to GNOME meanwhile"
python3 "$HERE/fake_mpris.py" beta "Song B" Playing > $T/beta.log 2>&1 & B=$!
sleep 6.5; call Start t2 "make"; sleep 1.2
sshot="$X JSON.stringify({ui:Main.screenshotUI.visible, op:i.opacity, splitShown:s.shown, splitOp:s.opacity, reactive:i.reactive, canBeSeen:i.canBeSeen})"
ev "$X Main.screenshotUI.open().catch(err => log('di-test screenshot open failed: ' + err)); 'ok'"; sleep 2; echo "real open():"; ev "$sshot"
ev "$X Main.screenshotUI.close(true); 'ok'"; sleep 0.6
# The nested session may refuse the UI's grab; toggling visibility is what open()/close() do.
echo "simulated open/close:"
ev "$X Main.screenshotUI.visible = true; 'ok'"; sleep 0.5; ev "$sshot"
ev "$X Main.screenshotUI.visible = false; 'ok'"; sleep 0.5; ev "$sshot"
call Finish t2 0 0.5; sleep 0.5

echo "-- disable/enable with a split showing leaves no extra actors"
call Start t3 "long"; sleep 1.2; ev "$state"; ev "$count"
gnome-extensions disable $U; sleep 0.5; ev "$count"
gnome-extensions enable $U; wait_active; sleep 1; ev "$count"
for n in 1 2 3; do gnome-extensions disable $U; gnome-extensions enable $U; done; sleep 1; ev "$count"
ev "$X e._settings.reset('island-style'); 'ok'" >/dev/null
kill $B
