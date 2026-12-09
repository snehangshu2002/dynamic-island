# Fluid style: default style, long expo reshape, content fade-in, light sweep on takeover,
# album-colour glow while media plays (default colour for unreadable art), clean disable.
# Saves screenshots of the island to $SHOTS (default: the run's temp dir).
U=$UUID
SHOTS=${SHOTS:-$T}
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj; const C=imports.gi.Clutter; const i=e._island; const fx=i._fx;'
shot() { ev "$X const Shell=imports.gi.Shell; const [x,y]=i.get_transformed_position(); const s=new Shell.Screenshot(); const f=imports.gi.Gio.File.new_for_path('$SHOTS/$1.png').replace(null,false,0,null); s.screenshot_area(Math.round(x)-40, 0, Math.round(i.width)+80+300, Math.round(i.height)+y+30, f, () => f.close(null)); 'ok'" >/dev/null; sleep 0.6; }
gnome-extensions enable $U; wait_active; sleep 2
echo "-- default style is fluid"; ev "$X e._settings.get_string('animation-style')"
echo "-- idle pill"; shot idle
echo "-- media playing: glow on (default colour, fake art not readable), drifting"
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 0.9; ev "$X JSON.stringify({shine: fx._shineHalo.get_transition('translation-x') !== null, haloOp: fx._shineHalo.opacity})"
shot shine
sleep 5.5; ev "$X JSON.stringify({main:e._displayed()?.view, glow: fx._glowColor, blobOp: fx._blobs.map(b => b.opacity), drift: !!fx._blobs[0].get_transition('translation-x')})"
shot media-compact
echo "-- album colour glow"; ev "$X e._views.media._applyTint([200, 40, 120]); JSON.stringify(fx._glowColor)"
echo "-- click open: content fades in, island eases with expo over 850 ms"
ev "$X e._userExpanded=true; e._applyState(); JSON.stringify({op: Math.round(i.content.opacity), t: i.get_transition('width')?.get_duration()})"
sleep 1.2; ev "$X JSON.stringify({op: i.content.opacity, w: Math.round(i.width), h: Math.round(i.height)})"
shot media-expanded
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null
echo "-- paused: glow fades out, drift stops"
kill $A; sleep 2; ev "$X JSON.stringify({glow: fx._glowColor, drift: !!fx._blobs[0].get_transition('translation-x'), main:e._displayed()?.view})"
echo "-- dashboard open"; ev "$X e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 1.2; shot dashboard
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 1
echo "-- default style: hop instead of sweep"
ev "$X e._settings.set_string('animation-style','default'); i.nudge(); JSON.stringify({hop: !!i.get_transition('translation-y'), sweep: !!fx._shineHalo.get_transition('translation-x')})"
echo "-- disable/enable leaves no island actors"
gnome-extensions disable $U; sleep 0.8
ev "String(Main.layoutManager.uiGroup.get_children().filter(a => a.style_class?.startsWith('di-island')).length)"
gnome-extensions enable $U; wait_active; sleep 1
