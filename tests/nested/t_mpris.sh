# Fake players drive the MPRIS provider; assert the 'media' activity follows them.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj;'
cur="$X const c=e._queue.current; c ? JSON.stringify([c.id, c.data.title, c.data.status, c.data.identity, c.data.playerCount, c.data.canGoNext]) : 'none'"
# Player that exists before enable: picked up via ListNames.
python3 "$HERE/fake_mpris.py" alpha "Song A" Paused > $T/alpha.log 2>&1 & A=$!
sleep 1
gnome-extensions enable $U; wait_active; sleep 1
echo "-- existing paused player"; ev "$cur"
# Player appearing later and playing should take over (NameOwnerChanged).
python3 "$HERE/fake_mpris.py" beta "Song B" Playing > $T/beta.log 2>&1 & B=$!
sleep 1.5; echo "-- beta starts playing"; ev "$cur"
echo "-- controls on beta"; ev "$X e._mpris.playPause('org.mpris.MediaPlayer2.beta'); e._mpris.next('org.mpris.MediaPlayer2.beta'); 'ok'"
sleep 1; ev "$cur"; echo "beta calls: $(grep CALL $T/beta.log | tr '\n' ' ')"
echo "-- position"; ev "$X e._mpris.getPosition('org.mpris.MediaPlayer2.beta', p => globalThis.__diPos = p); 'ok'"; sleep 0.5; ev 'String(globalThis.__diPos)'
echo "-- nextPlayer switches"; ev "$X e._mpris.nextPlayer(); 'ok'"; sleep 0.3; ev "$cur"
echo "-- disable/enable keeps working"; gnome-extensions disable $U; sleep 0.5; ev "$X String(e._mpris) + ' ' + String(e._queue)"
gnome-extensions enable $U; wait_active; sleep 1.5; ev "$cur"
echo "-- kill beta then alpha"; kill $B; sleep 1; ev "$cur"; kill $A; sleep 1; ev "$cur"
ev "$X JSON.stringify([e._island.expanded, e._mpris.players.length])"
echo "-- playerctld is ignored (it only mirrors real players): expect none, 0"
python3 "$HERE/fake_mpris.py" playerctld "Mirror" Playing > $T/pctl.log 2>&1 & P=$!
sleep 1.5; ev "$cur"; ev "$X String(e._mpris.players.length)"; kill $P
