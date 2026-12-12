# Outside clicks close the dashboard even when they land on an app window (which mutter
# routes straight to the client, past the stage's captured-event).
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const C=imports.gi.Clutter; const i=e._island;'
state="$X JSON.stringify({exp:i.expanded, user:e._userExpanded, w:Math.round(i.width), modal:Main.modalCount, grab:!!e._grab})"
dev="$X global._diDev = (C.get_default_backend?.() ?? global.stage.context.get_backend()).get_default_seat().create_virtual_device(C.InputDeviceType.POINTER_DEVICE); 'ok'"
clickAt() { ev "$X const t=GLib.get_monotonic_time(); global._diDev.notify_absolute_motion(t, $1, $2); 'ok'" >/dev/null; sleep 0.3; ev "$X const t=GLib.get_monotonic_time(); global._diDev.notify_button(t, C.BUTTON_PRIMARY, C.ButtonState.PRESSED); global._diDev.notify_button(t+1000, C.BUTTON_PRIMARY, C.ButtonState.RELEASED); 'ok'" >/dev/null; sleep 0.8; }
centre="$X const [x,y]=i.get_transformed_position(); JSON.stringify([Math.round(x+i.width/2), Math.round(y+i.height/2)])"
xy() { ev "$centre" | grep -o '\[[0-9]*,[0-9]*\]' | tr -d '[]' | tr ',' ' '; }
gnome-extensions enable $U; wait_active; sleep 2; ev "$dev" >/dev/null
echo "-- baseline modal count (headless shell starts at 1)"; ev "String(Main.modalCount)"
WAYLAND_DISPLAY=di-nested-$$ GDK_BACKEND=wayland python3 "$HERE/fake_window.py" >$T/win.log 2>&1 & W=$!
sleep 3
ev "JSON.stringify(global.get_window_actors().map(a => a.meta_window.get_title()))"
echo "-- open dashboard"; clickAt $(xy); ev "$state"
echo "-- click on the app window closes it"; clickAt 900 700; ev "$state"
echo "-- open again, click the window again (already focused)"; clickAt $(xy); ev "$state"; clickAt 1200 800; ev "$state"
echo "-- open, Escape closes"; clickAt $(xy); ev "$state"
ev "$X const k=(C.get_default_backend?.() ?? global.stage.context.get_backend()).get_default_seat().create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE); const t=GLib.get_monotonic_time(); k.notify_keyval(t, C.KEY_Escape, C.KeyState.PRESSED); k.notify_keyval(t+1000, C.KEY_Escape, C.KeyState.RELEASED); 'ok'" >/dev/null; sleep 0.8; ev "$state"
echo "-- open, disable while open, re-enable: no stuck grab"; clickAt $(xy); ev "$state"; gnome-extensions disable $U; sleep 0.8
ev "String(Main.modalCount)"; gnome-extensions enable $U; wait_active; sleep 1; ev "$state"
kill $W
