# New macOS Island features: Bluetooth pure helper, Timer + Split Pill with Media,
# Media seek + openDashboard, Notification Banner Peek (skips initial, GSConnect, DND),
# File Drop Shelf, Scroll volume, and clean disable.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj; const i=e._island;'
gnome-extensions enable $U; wait_active; sleep 1.5

echo "-- 1: Bluetooth pure alert helper"
ev "$X (async () => { const uri=e.dir.get_child('providers').get_child('bluetooth.js').get_uri(); const m=await import(uri); return JSON.stringify({init:m.bluetoothAlertFor(null,{connected:true,name:'AirPods'}), conn:m.bluetoothAlertFor({connected:false,name:'AirPods Pro',icon:'audio-headphones',battery:85},{connected:true,name:'AirPods Pro',icon:'audio-headphones',battery:85}), disc:m.bluetoothAlertFor({connected:true,name:'AirPods Pro',icon:'audio-headphones',battery:85},{connected:false,name:'AirPods Pro',icon:'audio-headphones',battery:85}), mouse:m.mapBluetoothIcon('input-mouse')}); })()"

echo "-- 2: Timer start, tick, pause, +1m, notch hides split / pill shows 34x34 badge, finish"
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 2
ev "$X e._timer.start(3, 'Focus'); JSON.stringify({main:e._displayed()?.view, notchSplit:i._split.shown, timerText:e._views.timer._compactTime.text})"
ev "$X e._settings.set_string('island-style', 'pill'); 'ok'" >/dev/null; sleep 0.4
ev "$X JSON.stringify({pillSplit:i._split.shown, splitW:Math.round(i._split.width), secBadge:i.secondaryContent===e._views.media.badgeActor})"
ev "$X e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 0.4
ev "$X JSON.stringify({expandedHidesSplit:i._split.shown})"
ev "$X e._userExpanded=false; e._applyState(); e._settings.set_string('island-style', 'notch'); 'ok'" >/dev/null; sleep 0.3
sleep 1.2
ev "$X JSON.stringify({after1s:e._views.timer._compactTime.text})"
ev "$X e._timer.togglePause(); JSON.stringify({state:e._queue.all.find(a=>a.id==='timer')?.data?.state, btn:e._views.timer._pauseBtn.label})"
ev "$X e._timer.addMinutes(1); JSON.stringify({remAfterAdd:e._queue.all.find(a=>a.id==='timer')?.data?.remainingSec})"
ev "$X e._timer.start(1, 'Quick'); 'ok'" >/dev/null
sleep 2.3
ev "$X JSON.stringify({finView:e._displayed()?.view, finState:e._queue.all.find(a=>a.id==='timer')?.data?.state, exp:i.expanded, autoExp:e._views.timer.autoExpand, splitOnFin:i._split.shown})"
ev "$X e._timer.dismiss(); 'ok'" >/dev/null; sleep 0.4

echo "-- 3: Media compact 132x32, seekable props, visualizer active, openDashboard hides split pill"
ev "$X const d=e._queue.all.find(a=>a.id==='media')?.data; JSON.stringify({compactW:Math.round(i.width), hasTrackId:typeof d?.trackId==='string', canSeek:typeof d?.canSeek==='boolean', vizActive:e._views.media._compactViz._active})"
ev "$X e._views.media._actions.openDashboard(); 'ok'" >/dev/null; sleep 0.5
ev "$X JSON.stringify({main:e._displayed()?.view, exp:i.expanded, splitShown:i._split.shown})"
ev "$X e._close(); 'ok'" >/dev/null; sleep 0.4

echo "-- 3b: Paused-media 10s grace period clears media and resumes on Play"
gdbus call --session -d org.mpris.MediaPlayer2.alpha -o /org/mpris/MediaPlayer2 -m org.mpris.MediaPlayer2.Player.PlayPause >/dev/null
sleep 1
ev "$X JSON.stringify({duringGrace:e._displayed()?.view})"
sleep 10
ev "$X JSON.stringify({afterGrace:e._displayed()?.view})"
gdbus call --session -d org.mpris.MediaPlayer2.alpha -o /org/mpris/MediaPlayer2 -m org.mpris.MediaPlayer2.Player.PlayPause >/dev/null
sleep 0.6
ev "$X JSON.stringify({resumed:e._displayed()?.view})"
kill $A; sleep 1

echo "-- 4: Notification banner peek (new notification shows banner, GSConnect skipped, DND respected)"
mkdir -p "$XDG_DATA_HOME/applications"
printf '[Desktop Entry]\nType=Application\nName=TestApp\nExec=true\nNoDisplay=true\n' > "$XDG_DATA_HOME/applications/org.example.TestApp.desktop"
printf '[Desktop Entry]\nType=Application\nName=GSConnect\nExec=true\nNoDisplay=true\n' > "$XDG_DATA_HOME/applications/org.gnome.Shell.Extensions.GSConnect.desktop"
for k in $(seq 30); do
  r=$(ev "String(imports.gi.Shell.AppSystem.get_default().lookup_app('org.example.TestApp.desktop') !== null && imports.gi.Shell.AppSystem.get_default().lookup_app('org.gnome.Shell.Extensions.GSConnect.desktop') !== null)")
  case $r in *'"true"'*) break ;; esac; sleep 0.5
done
python3 "$HERE/fake_notify.py" org.example.TestApp n1 "Build Alert" "Compile finished cleanly"
sleep 0.6
ev "$X JSON.stringify({main:e._displayed()?.view, exp:i.expanded, title:e._views.notifBanner._title.text})"
ev "$X e._queue.remove('notif-banner'); 'ok'" >/dev/null; sleep 0.4
# GSConnect OTP notification should go to OTP (Priority 50), not trigger notifBanner over it
python3 "$HERE/fake_notify.py" org.gnome.Shell.Extensions.GSConnect n2 "Messages" "Your verification code is 482910"
sleep 0.5
ev "$X JSON.stringify({otpWon:e._displayed()?.view, hasNotifBanner:e._queue.all.some(a=>a.id==='notif-banner')})"
ev "$X e._otp?.dismiss(); 'ok'" >/dev/null; sleep 0.4
# DND suppresses notifBanner
ev "$X e._dashboard.actions.setDnd(true); 'ok'" >/dev/null; sleep 0.3
python3 "$HERE/fake_notify.py" org.example.TestApp n3 "SecretMsg" "Hidden under DND"
sleep 0.4
ev "$X JSON.stringify({underDnd:e._displayed()?.view})"
ev "$X e._dashboard.actions.setDnd(false); e._dashboard.actions.clearAll(); 'ok'" >/dev/null; sleep 0.3

echo "-- 5: File Drop Shelf addUris, count, remove, clear"
ev "$X const s=e._views.dashboard.shelf; const n=s.addUris(['file:///tmp/demo1.txt','file:///tmp/demo2.png']); const c1=s.count; s.remove('file:///tmp/demo1.txt'); const c2=s.count; s.clear(); JSON.stringify({added:n, c1, c2, afterClear:s.count})"

echo "-- 6: Clean disable leaves 0 island actors and no leaks"
ev "$X e._timer.start(30, 'LeaveRunning'); 'ok'" >/dev/null
gnome-extensions disable $U; sleep 0.5
ev "JSON.stringify({islands:Main.layoutManager.uiGroup.get_children().filter(a=>a.style_class?.startsWith('di-island')).length, ears:Main.layoutManager.uiGroup.get_children().filter(a=>a.style_class==='di-notch-ear').length})"
gnome-extensions enable $U; wait_active; sleep 0.5
echo "-- no notification secrets in shell log"
grep -c "Hidden under DND\|482910" "$LOG" || true
