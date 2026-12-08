# Media view: compact by default, click opens details, buttons drive the fake player.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj; const v=e._views?.media;'
state="$X const c=e._island._content.get_child(); JSON.stringify({exp:e._island.expanded, w:e._island.width, h:e._island.height, child:c?.style_class ?? null, title:v._title.text, artist:v._artist.text, play:v._playButton.child.icon_name, playerBtn:v._playerButton.visible, fill:Math.round(v._fill.scale_x*1000)/1000, poll:v._pollId>0})"
gnome-extensions enable $U; wait_active; sleep 1
echo "-- no player: idle"; ev "$state"
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 1.5; echo "-- playing: compact"; ev "$state"
echo "-- click background: expands"; ev "$X e._onIslandClicked(); 'ok'"; sleep 1.5; ev "$state"
echo "-- press play/pause + next buttons"; ev "$X v._playButton.emit('clicked', 1); v._nextButton.emit('clicked', 1); 'ok'"
sleep 1.5; ev "$state"; echo "alpha calls: $(grep CALL $T/alpha.log | tr '\n' ' ')"
echo "-- second player shows switch button"; python3 "$HERE/fake_mpris.py" beta "Song B" Playing > $T/beta.log 2>&1 & B=$!
sleep 1.5; ev "$state"
echo "-- player button switches back"; ev "$X v._playerButton.emit('clicked', 1); 'ok'"; sleep 0.5; ev "$state"
echo "-- click again: collapses, polling stops"; ev "$X e._onIslandClicked(); 'ok'"; sleep 1; ev "$state"
echo "-- disable/enable with players running"
gnome-extensions disable $U; sleep 0.5
ev 'JSON.stringify(Main.layoutManager.uiGroup.get_children().filter(a => a.style_class === "di-island").length)'
gnome-extensions enable $U; wait_active; sleep 1.5; ev "$state"
kill $A $B; sleep 1.5; echo "-- players gone: idle"; ev "$state"
