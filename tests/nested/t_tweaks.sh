# Shell tweaks (Desktop page): each one on → effect, off → GNOME back to normal;
# all on + disable → everything restored; re-enable re-applies.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj; const s=e._settings; const St=imports.gi.St; const dm=Main.panel.statusArea.dateMenu;'
# Snapshot of everything the tweaks touch. Prototype patches are detected by comparing with the
# originals saved at the start of the test.
snap="$X const W=global._diProto; const kb=Main.panel.statusArea.keyboard?.container; JSON.stringify({clock: dm.container.get_parent()===Main.panel._rightBox ? 'right' : (dm.container.get_parent()===Main.panel._centerBox ? 'centre' : 'other'), kb: kb?.visible ?? null, dot: dm._indicator.visible, events: dm._eventsItem.visible, clocks: dm._clocksItem.visible, weather: dm._weatherItem.visible, wsPopupPatched: W.ws.prototype.display !== W.wsDisplay, bgMenuPatched: W.bg.prototype.open !== W.bgOpen, searchH: Main.overview.searchEntry.get_parent().height, slow: St.Settings.get().slow_down_factor, active: [...(e._tweaks?.[0].active ?? []), ...(e._tweaks?.[1].active ?? [])].length})"
on() { ev "$X s.set_value('$1', new GLib.Variant('${3:-b}', $2)); 'ok'" >/dev/null; sleep 0.3; }
gnome-extensions enable $U; wait_active; sleep 1
# Remember GNOME's originals before any tweak runs (all keys default off).
ev "const ws=imports.ui.workspaceSwitcherPopup?.WorkspaceSwitcherPopup; 'x'" >/dev/null
ev "global._diProto = {}; 'ok'" >/dev/null
ev "(async () => { const ws=(await import('resource:///org/gnome/shell/ui/workspaceSwitcherPopup.js')).WorkspaceSwitcherPopup; const bg=(await import('resource:///org/gnome/shell/ui/backgroundMenu.js')).BackgroundMenu; global._diProto={ws, wsDisplay: ws.prototype.display, bg, bgOpen: bg.prototype.open}; })(); 'ok'" >/dev/null
sleep 0.5
echo "-- baseline (all off)"; BASE=$(ev "$snap"); echo "$BASE"

# Make GNOME want the hidden items visible, so hiding is observable in the headless session.
ev "$X dm._clocksItem.visible=true; dm._weatherItem.visible=true; dm._eventsItem.visible=true; dm._indicator.visible=true; if (Main.panel.statusArea.keyboard) Main.panel.statusArea.keyboard.container.visible=true; 'ok'" >/dev/null
echo "-- forced-visible baseline"; ev "$snap"

for k in tweak-clock-right tweak-hide-keyboard-indicator tweak-hide-notification-dot tweak-hide-calendar-events tweak-hide-world-clocks tweak-hide-calendar-weather tweak-no-workspace-popup tweak-no-desktop-menu tweak-hide-overview-search tweak-focus-attention tweak-start-on-desktop; do
  on $k true; echo "-- $k ON"; ev "$snap"
  on $k false; echo "   OFF"; ev "$snap"
done
echo "-- GNOME re-shows a hidden section: stays hidden, and comes back after OFF"
on tweak-hide-world-clocks true; ev "$X dm._clocksItem.visible=true; String(dm._clocksItem.visible)"
on tweak-hide-world-clocks false; ev "$X String(dm._clocksItem.visible)"

echo "-- animation speed fastest, then default"
on tweak-animation-speed "'fastest'" s; ev "$X String(St.Settings.get().slow_down_factor)"
on tweak-animation-speed "'default'" s; ev "$X String(St.Settings.get().slow_down_factor)"

echo "-- Super: count overview toggles and app-grid shifts for one press (GNOME's handler blocked => toggles stay 1)"
spy="global._diT=0; global._diS=0; const o=Main.overview; const c=o._overview.controls; if (!global._diOrig) global._diOrig={t:o.toggle, s:c._shiftState}; o.toggle=function(){ global._diT++; }; c._shiftState=function(){ global._diS++; }; 'ok'"
unspy="const o=Main.overview; const c=o._overview.controls; o.toggle=global._diOrig.t; c._shiftState=global._diOrig.s; 'ok'"
press="global.display.emit('overlay-key'); JSON.stringify({toggles: global._diT, shifts: global._diS})"
ev "$spy" >/dev/null; echo "   GNOME default:"; ev "$press"
on tweak-super-overview-only true; ev "$spy" >/dev/null; echo "   tweak on:"; ev "$press"
on tweak-super-overview-only false; ev "$spy" >/dev/null; echo "   tweak off again:"; ev "$press"
ev "$unspy" >/dev/null

echo "-- all on, then disable: everything restored"
for k in tweak-clock-right tweak-hide-keyboard-indicator tweak-hide-notification-dot tweak-hide-calendar-events tweak-hide-world-clocks tweak-hide-calendar-weather tweak-no-workspace-popup tweak-no-desktop-menu tweak-super-overview-only tweak-hide-overview-search tweak-focus-attention; do on $k true; done
on tweak-animation-speed "'fastest'" s
ev "$snap"
ev "$spy" >/dev/null; echo "   all on, one Super press:"; ev "$press"; ev "$unspy" >/dev/null
gnome-extensions disable $U; sleep 0.8
echo "   after disable:"; ev "const St=imports.gi.St; const dm=Main.panel.statusArea.dateMenu; const W=global._diProto; JSON.stringify({clock: dm.container.get_parent()===Main.panel._centerBox ? 'centre' : 'moved', dot: dm._indicator.visible, clocks: dm._clocksItem.visible, wsPopupPatched: W.ws.prototype.display !== W.wsDisplay, bgMenuPatched: W.bg.prototype.open !== W.bgOpen, searchH: Main.overview.searchEntry.get_parent().height, slow: St.Settings.get().slow_down_factor})"
ev "$spy" >/dev/null; echo "   after disable, one Super press:"; ev "$press"; ev "$unspy" >/dev/null
echo "-- re-enable re-applies the saved switches"
gnome-extensions enable $U; wait_active; sleep 1; ev "$snap"
