# Copied images in clipboard history: the thumbnail used to crash the Shell (freed GBytes).
# Copies a PNG several times, opens/closes the Clipboard tab repeatedly, then checks the
# Shell is alive and a hidden tray indicator stays hidden in the island.
U=$UUID
PNG=/usr/share/pixmaps/Zoom.png
[ -f "$PNG" ] || PNG=/usr/share/icons/hicolor/256x256/apps/fedora-logo-icon.png
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const d=e._views?.dashboard; const St=imports.gi.St; const Gio=imports.gi.Gio;'
gnome-extensions enable $U; wait_active; sleep 2
ev "$X e._settings.set_boolean('enable-clipboard-history', true); 'ok'" >/dev/null; sleep 0.5
for i in 1 2 3 4 5 6; do
  ev "$X const [, b] = Gio.File.new_for_path('$PNG').load_contents(null); const g = new imports.gi.GLib.Bytes(b); St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD, 'image/png', g); 'ok'" >/dev/null
  sleep 0.4
  ev "$X e._extras.toggleClipboard(); 'ok'" >/dev/null; sleep 0.4
  ev "$X e._extras.toggleClipboard(); 'ok'" >/dev/null; sleep 0.3
  ev "$X St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, 'text $i'); 'ok'" >/dev/null; sleep 0.3
done
ev "$X imports.system.gc(); 'ok'" >/dev/null; sleep 1
echo "-- alive + items"
ev "$X JSON.stringify(e._extras._clips.items.map(i => i.kind))"
echo "-- tray: a hidden indicator stays hidden in the island (shown = visible tray icons)"
ev "$X const b = new St.Button({label: 'x', visible: false}); global._diHid = b; Main.panel._rightBox.insert_child_at_index(b, 0); e._settings.set_boolean('tweak-tray-in-island', true); 'ok'" >/dev/null; sleep 1
ev "$X JSON.stringify({inTray: global._diHid.get_parent() === d.trayBox, visible: global._diHid.visible, row: d._trayRow.visible, shown: d.trayBox.get_children().filter(c => c.visible).length})"
ev "$X global._diHid.visible = true; JSON.stringify({row: d._trayRow.visible, shown: d.trayBox.get_children().filter(c => c.visible).length})"
ev "$X global._diHid.visible = false; e._settings.set_boolean('tweak-tray-in-island', false); JSON.stringify({back: global._diHid.get_parent() === Main.panel._rightBox, visible: global._diHid.visible})"
gnome-extensions disable $U; sleep 0.5; gnome-extensions enable $U; wait_active; sleep 1
echo "-- after re-enable"; ev '1+1'
