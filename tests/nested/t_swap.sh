# Swapping between lasting activities: real scroll on the island moves media -> dashboard,
# the island stays open, dots follow, arrows swap, a brief pop-up still takes over and hands
# back, closing returns to media, a new task drops the pick.
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const C=imports.gi.Clutter; const i=e._island;'
state="$X JSON.stringify({main:e._displayed()?.view, exp:i.expanded, pick:e._pager.picking, dots:i._dots.visible ? i._dotRow.get_children().filter(d=>d.visible).map(d=>d.child.has_style_pseudo_class('active')?1:0).join('') : '-', sec: e._secondaryView ? Object.keys(e._views).find(k=>e._views[k]===e._secondaryView) : null})"
dev="$X global._diDev = (C.get_default_backend?.() ?? global.stage.context.get_backend()).get_default_seat().create_virtual_device(C.InputDeviceType.POINTER_DEVICE); 'ok'"
centre="$X const [x,y]=i.get_transformed_position(); JSON.stringify([Math.round(x+i.width/2), Math.round(y+8)])"
xy() { ev "$centre" | grep -o '\[[0-9]*,[0-9]*\]' | tr -d '[]' | tr ',' ' '; }
moveTo() { ev "$X global._diDev.notify_absolute_motion(GLib.get_monotonic_time(), $1, $2); 'ok'" >/dev/null; sleep 0.3; }
wheel() { ev "$X global._diDev.notify_discrete_scroll(GLib.get_monotonic_time(), C.ScrollDirection.$1, C.ScrollSource.WHEEL); 'ok'" >/dev/null; sleep 0.6; }
key() { ev "$X const k=(C.get_default_backend?.() ?? global.stage.context.get_backend()).get_default_seat().create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE); const t=GLib.get_monotonic_time(); k.notify_keyval(t, C.KEY_$1, C.KeyState.PRESSED); k.notify_keyval(t+1000, C.KEY_$1, C.KeyState.RELEASED); 'ok'" >/dev/null; sleep 0.6; }
call() { gdbus call --session -d io.github.snehangshu2002.DynamicIsland -o /io/github/snehangshu2002/DynamicIsland/Tasks -m io.github.snehangshu2002.DynamicIsland.Tasks.$1 "${@:2}" >/dev/null; }
gnome-extensions enable $U; wait_active; sleep 2; ev "$dev" >/dev/null
ev "$X e._settings.set_boolean('scroll-volume', false); 'ok'" >/dev/null
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 6.5
echo "-- media playing, compact"; ev "$state"
echo "-- open media, then scroll down on it: dashboard, still open, dots 01"
ev "$X e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 1
moveTo $(xy); wheel DOWN; ev "$state"
echo "-- second scroll wraps back to media (dots 10)"; wheel DOWN; ev "$state"
echo "-- burst of scrolls inside the cooldown counts once"; ev "$X e._swap(1); e._swap(1); e._swap(1); 'ok'" >/dev/null; ev "$state"; sleep 0.5
echo "-- Right arrow (grab held) swaps"; sleep 0.5; key Right; ev "$state"
echo "-- Left arrow swaps back"; key Left; ev "$state"
echo "-- scroll-volume ON: vertical wheel changes volume (no swap), Shift+wheel and horizontal still swap"
ev "$X e._settings.set_boolean('scroll-volume', true); 'ok'" >/dev/null
moveTo $(xy); wheel DOWN; ev "$state"
ev "$X global._diKb = (C.get_default_backend?.() ?? global.stage.context.get_backend()).get_default_seat().create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE); global._diKb.notify_keyval(GLib.get_monotonic_time(), C.KEY_Shift_L, C.KeyState.PRESSED); 'ok'" >/dev/null; sleep 0.2
wheel DOWN; ev "$state"
ev "$X global._diKb.notify_keyval(GLib.get_monotonic_time(), C.KEY_Shift_L, C.KeyState.RELEASED); 'ok'" >/dev/null; sleep 0.2
wheel RIGHT; ev "$state"
ev "$X e._settings.set_boolean('scroll-volume', false); 'ok'" >/dev/null
echo "-- clicking the second dot selects it; clicking the left arrow steps back; island stays open"
clickAt() { ev "$X global._diDev.notify_absolute_motion(GLib.get_monotonic_time(), $1, $2); global._diDev.notify_button(GLib.get_monotonic_time(), C.BUTTON_PRIMARY, C.ButtonState.PRESSED); global._diDev.notify_button(GLib.get_monotonic_time()+2000, C.BUTTON_PRIMARY, C.ButtonState.RELEASED); 'ok'" >/dev/null; sleep 0.6; }
posOf() { ev "$X const a=$1; const [x,y]=a.get_transformed_position(); JSON.stringify([Math.round(x+a.width/2), Math.round(y+a.height/2)])" | grep -o '\[[0-9]*,[0-9]*\]' | tr -d '[]' | tr ',' ' '; }
clickAt $(posOf "i._dotRow.get_child_at_index(1)"); ev "$state"
clickAt $(posOf "i._prevPage"); ev "$state"
clickAt $(posOf "i._nextPage"); ev "$state"
echo "-- caps lock alert takes over (no dots), then hands back to the pick"
key Caps_Lock; ev "$state"; sleep 2.6; ev "$state"; key Caps_Lock; sleep 2.6
echo "-- open on the dashboard, Escape closes and goes back to media"; ev "$X e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 0.5; key Right; ev "$state"; key Escape; ev "$state"
echo "-- compact: scroll swaps to dashboard; a new running task drops the pick"
moveTo $(xy); wheel UP; ev "$state"
call Start t9 "sleep 99" ; sleep 0.5; ev "$state"
call Finish t9 0 1; sleep 3
kill $A; sleep 1.5
echo "-- only dashboard left: no dots, no pick"; ev "$state"
gnome-extensions disable $U; sleep 0.5; ev "String(Main.layoutManager.uiGroup.get_children().filter(a => a.style_class?.startsWith('di-island')).length)"
