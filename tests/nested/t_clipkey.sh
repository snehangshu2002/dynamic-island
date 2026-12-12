# Win+V opens the island's Clipboard tab and closes it again; no binding while clipboard
# history is off, and the binding is gone after disable.
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const d=e._views?.dashboard; const C=imports.gi.Clutter;'
key() { ev "$X const t=GLib.get_monotonic_time(); for (const k of [$1]) global._diKb.notify_keyval(t, k, C.KeyState.PRESSED); for (const k of [$1].reverse()) global._diKb.notify_keyval(t+2000, k, C.KeyState.RELEASED); 'ok'" >/dev/null; sleep 0.8; }
state="$X JSON.stringify({bound:e._extras._clipKeybound, open:e._activeView===d && e._isExpanded(), tab:d.tab})"
gnome-extensions enable $U; wait_active; sleep 2
ev "$X global._diKb ??= (C.get_default_backend?.() ?? global.stage.context.get_backend()).get_default_seat().create_virtual_device(C.InputDeviceType.KEYBOARD_DEVICE); 'ok'" >/dev/null
echo "-- 1: history off -> not bound, Win+V does nothing"
ev "$state"; key "C.KEY_Super_L, C.KEY_v"; ev "$state"
echo "-- 2: history on -> Win+V opens the Clipboard tab"
ev "$X e._settings.set_boolean('enable-clipboard-history', true); 'ok'" >/dev/null; sleep 0.5
key "C.KEY_Super_L, C.KEY_v"; ev "$state"
echo "-- 3: Win+V again closes it"
key "C.KEY_Super_L, C.KEY_v"; ev "$state"
echo "-- 4: disable -> binding removed"
gnome-extensions disable $U; sleep 0.5
ev "JSON.stringify({action: global.display.get_keybinding_action(55, imports.gi.Clutter.ModifierType.MOD4_MASK)})"
gnome-extensions enable $U; wait_active; sleep 1.5
ev "$state"
