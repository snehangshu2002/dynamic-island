# System alerts: Caps/Num Lock, Do Not Disturb, power, removable drives.
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const Gio=imports.gi.Gio; const Clutter=imports.gi.Clutter; const [lk, dnd, pw, rm]=e._alertProviders ?? [];'
state="$X const v=e._views.alert; const a=e._queue.all.find(x=>x.id==='alert'); JSON.stringify({main:e._displayed()?.view ?? null, src:a?.source ?? null, title:a ? v._title.text : null, detail:a ? v._detail.text : null, tone:a?.data.tone ?? null, exp:e._island.expanded, w:Math.round(e._island.width)})"
count='JSON.stringify(Main.layoutManager.uiGroup.get_children().filter(a => a.style_class?.startsWith("di-island")).length)'
key() { ev "$X const d=(Clutter.get_default_backend?.() ?? global.stage.context.get_backend()).get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE); const t=GLib.get_monotonic_time(); d.notify_keyval(t, Clutter.KEY_$1, Clutter.KeyState.PRESSED); d.notify_keyval(t+1000, Clutter.KEY_$1, Clutter.KeyState.RELEASED); 'ok'" >/dev/null; }
power() { ev "$X const real=pw._proxy; pw._proxy={IsPresent:true, Percentage:$1, State:$2}; pw._onChanged(); pw._proxy=real; 'ok'" >/dev/null; }
mount() { ev "$X rm._onMount({is_shadowed:()=>false, get_drive:()=>($2 ? {is_removable:()=>true, is_media_removable:()=>false} : null), can_eject:()=>$2, get_name:()=>'KINGSTON', get_symbolic_icon:()=>new Gio.ThemedIcon({names:['drive-removable-media-usb-symbolic','drive-removable-media-symbolic']})}, $1); 'ok'" >/dev/null; }
gnome-extensions enable $U; wait_active; sleep 1

echo "-- idle, 4 providers, UPower read"; ev "$state"
ev "$X JSON.stringify({providers:e._alertProviders.length, upower:pw._last})"

echo "-- Caps Lock on (virtual keyboard)"; key Caps_Lock; sleep 0.6; ev "$state"
echo "-- Caps Lock off replaces it"; key Caps_Lock; sleep 0.6; ev "$state"
sleep 2.2; echo "-- after 2 s: idle"; ev "$state"
echo "-- Num Lock"; key Num_Lock; sleep 0.6; ev "$state"; key Num_Lock; sleep 2.5

echo "-- Do Not Disturb on, then off"
ev "$X new Gio.Settings({schema_id:'org.gnome.desktop.notifications'}).set_boolean('show-banners', false); 'ok'"; sleep 0.6; ev "$state"
ev "$X new Gio.Settings({schema_id:'org.gnome.desktop.notifications'}).set_boolean('show-banners', true); 'ok'"; sleep 0.6; ev "$state"; sleep 2.2

echo "-- power: plug in, full, unplug, 21->20 low, 15->10 low, 12->11 nothing"
ev "$X pw._last={present:true, percent:45, state:2}; 'ok'"
power 45 1; sleep 0.4; ev "$state"
power 100 4; sleep 0.4; ev "$state"
power 100 2; sleep 0.4; ev "$state"
ev "$X pw._last={present:true, percent:21, state:2}; 'ok'"; power 20 2; sleep 0.4; ev "$state"
ev "$X pw._last={present:true, percent:15, state:2}; 'ok'"; power 10 2; sleep 0.4; ev "$state"
sleep 2.2; ev "$X pw._last={present:true, percent:12, state:2}; 'ok'"; power 11 2; sleep 0.4; echo "   (expect idle)"; ev "$state"
ev "$X pw._last={present:true, percent:30, state:2}; 'ok'"; power 0 2; sleep 0.3; echo "   unreadable 0% is not low:"; ev "$X String(e._queue.all.some(a=>a.id==='alert'))"
echo "-- power: first reading and no battery never alert"
ev "$X pw._last=null; 'ok'"; power 50 1; sleep 0.3; ev "$X String(e._queue.all.some(a=>a.id==='alert'))"
ev "$X pw._last={present:false, percent:0, state:0}; 'ok'"; power 50 1; sleep 0.3; ev "$X String(e._queue.all.some(a=>a.id==='alert'))"

echo "-- USB drive connected / removed; non-removable ignored"
mount true true; sleep 0.4; ev "$state"; ev "$X String(e._views.alert._icon.gicon?.to_string())"
mount false true; sleep 0.4; ev "$state"; sleep 2.2
mount true false; sleep 0.4; echo "   (expect idle)"; ev "$state"

echo "-- setting off: no Caps Lock alert"
ev "$X e._settings.set_boolean('alert-lock-keys', false); 'ok'"; key Caps_Lock; sleep 0.6; ev "$state"
key Caps_Lock; ev "$X e._settings.set_boolean('alert-lock-keys', true); 'ok'"; sleep 0.5

echo "-- alert over media: media goes to the split pill, then returns"
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 6.5; mount true true; sleep 0.5
ev "$state"; ev "$X JSON.stringify({split:e._island._split.shown, sec:e._island.secondaryContent === e._views.media.compactActor})"
sleep 2.2; ev "$state"
echo "-- OSD outranks an alert"
mount true true; sleep 0.3; ev "$X $OSD(new Gio.ThemedIcon({name:'audio-volume-medium-symbolic'}), null, 0.5, 1); 'ok'"; sleep 0.4; ev "$state"
kill $A; sleep 2.5

echo "-- disable during an alert, then enable"
key Caps_Lock; sleep 0.3
gnome-extensions disable $U; sleep 0.5; ev "$count"
gnome-extensions enable $U; wait_active; sleep 1; ev "$count"; ev "$state"
key Caps_Lock; sleep 0.6; ev "$state"
