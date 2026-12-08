# OSD view in replace mode: island shows the level, GNOME's OSD stays hidden; fallbacks go to GNOME.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj; const Gio=imports.gi.Gio; const m=Main.osdWindowManager; const v=e._views?.osd;'
state="$X const c=e._island._content.get_child(); JSON.stringify({exp:e._island.expanded, w:e._island.width, h:e._island.height, child:c?.style_class ?? null, value:v._value.text, fill:Math.round(v._fill.scale_x*100)/100, over:v._fill.has_style_class_name('di-osd-fill-over'), icon:v._icon.gicon?.to_string() ?? null, gnome:m._osdWindows.map(w=>w.visible)})"
vol="m.show(-1, new Gio.ThemedIcon({name:'audio-volume-medium-symbolic'}), null"
gnome-extensions enable $U; wait_active; sleep 1
echo "-- volume 0.5"; ev "$X $vol, 0.5, 1); 'ok'"; sleep 0.6; ev "$state"
echo "-- held key: 0.6 then 0.7"; ev "$X $vol, 0.6, 1); 'ok'"; sleep 0.3; ev "$X $vol, 0.7, 1); 'ok'"; sleep 0.6; ev "$state"
sleep 2; echo "-- after timeout: idle"; ev "$state"
echo "-- overamplified 1.2/1.5"; ev "$X $vol, 1.2, 1.5); 'ok'"; sleep 0.6; ev "$state"; sleep 2
echo "-- brightness via ShowOSD"; gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.ShowOSD "{'icon': <'display-brightness-symbolic'>, 'level': <0.4>}"; sleep 0.6; ev "$state"; sleep 2
echo "-- OSD interrupts media, media returns"
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 1.5; ev "$X e._queue.current.view"
ev "$X $vol, 0.3, 1); 'ok'"; sleep 0.6; ev "$X e._queue.current.view + ' ' + e._island._content.get_child()?.style_class"
sleep 2; ev "$X e._queue.current.view + ' ' + e._island._content.get_child()?.style_class + ' exp=' + e._island.expanded"
kill $A; sleep 1
echo "-- fallback: island hidden (fullscreen) -> GNOME OSD"; ev "$X e._island.visible=false; $vol, 0.8, 1); const r=JSON.stringify([e._queue.all.length, m._osdWindows.map(w=>w.visible)]); e._island.visible=true; r"
sleep 2
echo "-- fallback: higher-priority activity on island -> GNOME OSD"
ev "$X const St=imports.gi.St; e._views.stub={autoExpand:true, expandedSize:[200,40], actor:new St.Widget(), update(){}, setExpanded(){}, destroy(){this.actor.destroy();}}; m.hideAll(); e._queue.push({id:'hi',source:'test',priority:50,view:'stub',data:{},timeoutMs:0,sticky:true}); $vol, 0.9, 1); const r=JSON.stringify([e._queue.all.map(a=>a.id), m._osdWindows.map(w=>w.visible)]); e._queue.remove('hi'); r"
echo "-- disable/enable"; gnome-extensions disable $U; sleep 0.5; ev "$X JSON.stringify([Object.hasOwn(m,'show'), Main.layoutManager.uiGroup.get_children().filter(a=>a.style_class==='di-island').length])"
gnome-extensions enable $U; wait_active; sleep 0.5; ev "$X m.hideAll(); 'ok'"; sleep 1; ev "$X $vol, 0.5, 1); 'ok'"; sleep 0.6; ev "$state"
