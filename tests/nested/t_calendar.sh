# Calendar tab: own events (add / parse preview / delete / persist), day picking, busy dots,
# desktop calendars opt-in (requestRange wrapper installed and restored), alarm alert, world
# clocks strip, and enable/disable cycles with the date menu's requestRange left as found.
# Never touches the network. Run through run.sh (headless, one session at a time).
U=$UUID
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const d=e._views?.dashboard; const c=d._calendar; const cal=e._extras._calendar;'
gnome-extensions enable $U; wait_active; sleep 2

echo "-- 1: model wired, grid has 42 clickable day buttons, today selected"
ev "$X JSON.stringify({model: Boolean(c._model), cells: c._cells.length, button: c._cells[0].constructor.name, selected: c._cells.filter(x => x.has_style_class_name('di-dash-day-selected')).length, today: c._cells.filter(x => x.has_style_class_name('di-dash-day-today')).length})"
echo "-- 2: add an event through the agenda entry (Enter), a row appears, the day gets a dot"
ev "$X c._agenda.entry.text = 'Dinner 8pm'; c._agenda._updatePreview(); const p = c._agenda._preview.text; c._agenda.entry.clutter_text.emit('activate'); JSON.stringify({preview: p, rows: c._agenda._rows.size, entry: c._agenda.entry.text, dots: c._cells.filter(x => x._dot.opacity > 0).length})"
sleep 0.6
echo "-- 3: pick tomorrow: agenda swaps, heading says Tomorrow; Today button returns"
ev "$X const i = c._cells.findIndex(x => x.has_style_class_name('di-dash-day-today')); c._cells[i + 1].emit('clicked', 1); const h = c._agenda._head.text; c._todayButton.emit('clicked', 1); JSON.stringify({h, back: c._agenda._head.text})"
echo "-- 4: the file was written and holds the event (title never logged)"
sleep 1; test -s "$XDG_DATA_HOME/dynamic-island/events.json" && echo "events.json present"
echo "-- 5: delete (x) removes the row after the fade"
ev "$X const row = [...c._agenda._rows.values()][0]; row.get_last_child().emit('clicked', 1); 'ok'" >/dev/null; sleep 0.5
ev "$X JSON.stringify({rows: c._agenda._rows.size, left: c._agenda._list.get_n_children()})"

echo "-- 6: desktop calendars off by default: shell's requestRange untouched; on: wrapped; off: restored"
DM='const dm = Main.panel.statusArea.dateMenu; const src = dm?._eventSource;'
ev "$X $DM JSON.stringify({own: src ? Object.hasOwn(src, 'requestRange') : null, desktop: cal.hasDesktop})"
ev "$X $DM e._settings.set_boolean('show-desktop-calendars', true); JSON.stringify({own: src ? Object.hasOwn(src, 'requestRange') : null, desktop: cal.hasDesktop})"
ev "$X $DM e._settings.set_boolean('show-desktop-calendars', false); JSON.stringify({own: src ? Object.hasOwn(src, 'requestRange') : null, desktop: cal.hasDesktop})"

echo "-- 7: alarm: an event 10 minutes ahead pushes an alert activity (checked by hand-driving the check)"
ev "$X const now = GLib.DateTime.new_now_local().add_minutes(10); const t = now.format('%H:%M'); e._extras._alarm._last = Date.now() - 120000; cal.add(now.format('%Y-%m-%d'), 'Alarm test ' + t); e._extras._alarm._check(); JSON.stringify({alert: e._queue.all.some(a => a.id === 'alert' && a.source === 'calendar')})"

echo "-- 8: world clocks strip reads GNOME's list without errors"
ev "$X JSON.stringify({visible: c._world.actor.visible, cities: c._world._cells.length})"

echo "-- 9: three enable/disable cycles leave nothing behind"
for n in 1 2 3; do gnome-extensions disable $U; sleep 1; gnome-extensions enable $U; wait_active; sleep 1; done
ev "JSON.stringify(Main.layoutManager.uiGroup.get_children().filter(a=>a.style_class?.startsWith('di-')).length)"
ev "$DM JSON.stringify({own: dm?._eventSource ? Object.hasOwn(dm._eventSource, 'requestRange') : null})"
echo "-- no JS errors in the shell log"; grep -c -E "JS ERROR|TypeError|ReferenceError" $LOG
