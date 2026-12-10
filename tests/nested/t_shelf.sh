# File Drop Shelf: D-Bus AddUris/GetUris, dedupe, scheme filter, cap, Changed signal,
# clipboard round trip, Send to Phone without GSConnect, drop helper lifecycle, clean teardown.
# Run with the host display unset so the helper can only ever reach the headless compositor:
#   env -u DISPLAY -u WAYLAND_DISPLAY tests/nested/run.sh tests/nested/t_shelf.sh
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const s=e._views.dashboard.shelf;'
DEST=io.github.snehangshu2002.DynamicIsland
OP=/io/github/snehangshu2002/DynamicIsland/Shelf
IF=$DEST.Shelf
call() { gdbus call --session -d $DEST -o $OP -m $IF.$1 "${@:2}"; }
gnome-extensions enable $U; wait_active; sleep 1

echo "-- shell WAYLAND_DISPLAY / DISPLAY seen by children"
WD=$(ev 'JSON.stringify([GLib.getenv("WAYLAND_DISPLAY"), GLib.getenv("DISPLAY")])'); echo "$WD"

echo "-- add: path + uri dedupe, escaping dedupe, bad schemes dropped (expect 3)"
call AddUris "['file:///tmp/a%20b.txt', '/tmp/a b.txt', '/tmp/c.txt', 'file:///tmp/c.txt', 'javascript:alert(1)', 'data:text/plain,x', 'relative/path', 'https://example.com/x']"
call GetUris
echo "-- view agrees"; ev "$X JSON.stringify({count:s.count, actionBar:s._actionBar.visible, phone:s._phoneBtn.visible, copyAll:s._copyAllBtn.visible, paste:s._pasteBtn.visible, dragAll:s._dragAllBtn.visible})"

echo "-- Changed signal on add"
( timeout 3 gdbus monitor --session --dest $DEST --object-path $OP > $T/mon.log 2>&1 & ); sleep 1
call AddUris "['/tmp/d.txt']" >/dev/null; sleep 1.5
grep -c "Shelf.Changed" $T/mon.log

echo "-- cap at 20 items and 64 URIs per call"
LIST=$(python3 -c "print(repr(['/tmp/cap%d' % i for i in range(100)]))")
call AddUris "$LIST"; ev "$X String(s.count)"
echo "-- oversized uri refused"
call AddUris "['/tmp/$(printf 'y%.0s' $(seq 5000))']"

echo "-- clipboard: copy writes text/uri-list, paste reads it back"
ev "$X s.clear(); e._shelf._actions.copy(['file:///tmp/p1.txt','file:///tmp/p 2.txt']); 'copied'"
sleep 0.5
ev "$X (async () => { const St=imports.gi.St; const types=St.Clipboard.get_default().get_mimetypes(St.ClipboardType.CLIPBOARD); const got=await new Promise(r=>e._shelf._actions.paste(r)); return JSON.stringify({types, got}); })()"
echo "-- paste of plain-text paths"
ev "const St=imports.gi.St; St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, ['/tmp/t1.txt','~/t2.txt','not a path'].join(String.fromCharCode(10))); 'set'" >/dev/null; sleep 0.3
ev "$X (async () => JSON.stringify(await new Promise(r=>e._shelf._actions.paste(r))))()" | sed "s#$HOME#~HOME#g"

echo "-- send to phone without GSConnect: alert, no crash"
ev "$X s.addUris(['file:///tmp/p1.txt']); e._shelf._actions.sendToPhone(s.items); 'sent'" >/dev/null; sleep 1
ev "$X JSON.stringify(e._queue.all.filter(a=>a.source==='shelf').map(a=>a.data.title))"
ev "$X String(e._shelf._actions.canSendToPhone)"

case "$WD" in
  *di-nested*)
    echo "-- drop helper: start, window placed, overlay mode"
    ev "$X e._shelf.provider.openDropHelper({mode:'drop'}); JSON.stringify({running:e._shelf.provider.isDropHelperOpen(), mode:e._shelf.provider.helperMode})"
    sleep 4
    pgrep -fc "gjs -m .*tools/shelf-dn[d]" || true
    ev "JSON.stringify(global.get_window_actors().map(a=>a.meta_window).filter(w=>w.get_gtk_application_id()==='io.github.snehangshu2002.DynamicIsland.ShelfHelper').map(w=>{const r=w.get_frame_rect(); return {x:r.x,y:r.y,w:r.width,h:r.height,above:w.is_above()};}))"
    echo "-- closeDropHelper kills it"
    ev "$X e._shelf.provider.closeDropHelper(); String(e._shelf.provider.isDropHelperOpen())"; sleep 1
    pgrep -fc "gjs -m .*tools/shelf-dn[d]" || true
    echo "-- start again, then disable must kill it"
    ev "$X e._shelf.provider.openDropHelper({mode:'drop'}); 'started'" >/dev/null; sleep 3
    pgrep -fc "gjs -m .*tools/shelf-dn[d]" || true
    ;;
  *)
    echo "-- SKIP helper spawn: shell children would not be on the headless display"
    ;;
esac

echo "-- disable: object gone, no helper, no island actors"
gnome-extensions disable $U; sleep 1.5
call GetUris 2>&1 | head -1 | cut -c1-80
pgrep -fc "gjs -m .*tools/shelf-dn[d]" || true
ev "JSON.stringify({islands:Main.layoutManager.uiGroup.get_children().filter(a=>a.style_class?.startsWith('di-island')).length, helperWins:global.get_window_actors().filter(a=>a.meta_window.get_gtk_application_id()==='io.github.snehangshu2002.DynamicIsland.ShelfHelper').length})"

echo "-- enable again: empty shelf, service back; then cycle twice more"
gnome-extensions enable $U; wait_active; sleep 0.5
call GetUris
for i in 1 2; do gnome-extensions disable $U; sleep 0.5; gnome-extensions enable $U; wait_active; sleep 0.5; done
call AddUris "['/tmp/z.txt']"
echo "-- no shelf paths logged"
grep -c "a b.txt\|p1.txt\|cap1\b\|t1.txt" "$LOG" || true
