# OSD provider: level OSDs become 'osd' activities; others go only to GNOME; disable restores.
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const Gio=imports.gi.Gio; const m=Main.osdWindowManager;'
act="$X const a=e._queue.all.find(a=>a.id==='osd'); a ? JSON.stringify([a.data.kind, a.data.level, a.data.maxLevel, a.data.icon.to_string()]) : 'no-osd-activity'"
gnome_osd="$X JSON.stringify(m._osdWindows.map(w=>[w.visible, w._label.text]))"
patched="$X JSON.stringify({showOwn: Object.hasOwn(m,'show'), hideOwn: Object.hasOwn(m,'hideAll'), active: e?._osd?.active ?? null})"
gnome-extensions enable $U; wait_active; sleep 1
echo "-- patched"; ev "$patched"
echo "-- volume via show()"; ev "$X $OSD(new Gio.ThemedIcon({name:'audio-volume-medium-symbolic'}), null, 0.5, 1); 'ok'"; ev "$act"; ev "$gnome_osd"
sleep 2.5; echo "-- after timeout"; ev "$act"
echo "-- brightness via D-Bus ShowOSD"
gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.ShowOSD "{'icon': <'display-brightness-symbolic'>, 'level': <0.4>}"
sleep 0.3; ev "$act"
echo "-- caps-lock style (no level): GNOME only"; sleep 2; ev "$X e._queue.remove('osd'); $OSD(new Gio.ThemedIcon({name:'input-keyboard-symbolic'}), 'Caps Lock on', null); 'ok'"; ev "$act"; ev "$gnome_osd"
echo "-- hideAll clears"; ev "$X $OSD(new Gio.ThemedIcon({name:'audio-volume-high-symbolic'}), null, 1.2, 1.5); m.hideAll(); 'ok'"; ev "$act"
if [ "$(ev "typeof Main.osdWindowManager.showAll")" = "(true, '\"function\"')" ]; then
  echo "-- GNOME 51: showOne with level (expect volume 0.3)"; sleep 2; ev "$X e._queue.remove('osd'); m.showOne(0, new Gio.ThemedIcon({name:'audio-volume-low-symbolic'}), null, 0.3, 1); 'ok'"; ev "$act"
  echo "-- GNOME 51: per-monitor show() (expect brightness 0.7)"; ev "$X e._queue.remove('osd'); m.show(new Gio.ThemedIcon({name:'display-brightness-symbolic'}), null, {0: {level: 0.7}}); 'ok'"; ev "$act"
  echo "-- GNOME 51: showOne without level (expect GNOME only)"; ev "$X e._queue.remove('osd'); m.showOne(0, new Gio.ThemedIcon({name:'input-keyboard-symbolic'}), 'Caps Lock on'); 'ok'"; ev "$act"; ev "$gnome_osd"
fi
echo "-- disable restores (expect no own props)"; gnome-extensions disable $U; sleep 0.5; ev "$X JSON.stringify([...['show','showOne','showAll','hideAll'].map(n=>Object.hasOwn(m,n)), m.show.length])"
echo "-- enable again"; gnome-extensions enable $U; wait_active; sleep 0.5; ev "$patched"
echo "-- safeguard: unexpected show() signature"
gnome-extensions disable $U; sleep 0.3
ev "$X m.show = function (a, b) {}; 'sabotaged'"
gnome-extensions enable $U; wait_active; sleep 0.5; ev "$patched"
gnome-extensions disable $U; sleep 0.3; ev "$X delete m.show; String(m.show.length)"
