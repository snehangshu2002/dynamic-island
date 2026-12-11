# Spring style (default): springs drive size/radius, retarget keeps velocity, nudge kicks width,
# radius written only on whole-pixel change; Fluid style still eases (long expo reshape);
# content fade-in, light sweep on takeover, album-colour glow while media plays, clean disable.
# Saves screenshots of the island to $SHOTS (default: the run's temp dir).
U=$UUID
SHOTS=${SHOTS:-$T}
X='const e=Main.extensionManager.lookup("notchbar@snehangshu2002.github.io").stateObj; const C=imports.gi.Clutter; const i=e._island; const fx=i._fx;'
shot() { ev "$X const Shell=imports.gi.Shell; const [x,y]=i.get_transformed_position(); const s=new Shell.Screenshot(); const f=imports.gi.Gio.File.new_for_path('$SHOTS/$1.png').replace(null,false,0,null); s.screenshot_area(Math.round(x)-40, 0, Math.round(i.width)+80+300, Math.round(i.height)+y+30, f, () => f.close(null)); 'ok'" >/dev/null; sleep 0.6; }
gnome-extensions enable $U; wait_active; sleep 2
echo "-- animations enabled in this session (springs settle instantly if false)"; ev "imports.gi.St.Settings.get().enable_animations"
echo "-- default style is spring"; ev "$X JSON.stringify({style: e._settings.get_string('animation-style'), morph: i._morph.active, cls: i.has_style_class_name('di-island-spring')})"
echo "-- idle pill"; shot idle
echo "-- media playing: glow on (default colour, fake art not readable), drifting"
python3 "$HERE/fake_mpris.py" alpha "Song A" Playing > $T/alpha.log 2>&1 & A=$!
sleep 0.9; ev "$X JSON.stringify({shine: fx._shineHalo.get_transition('translation-x') !== null, haloOp: fx._shineHalo.opacity})"
shot shine
sleep 5.5; ev "$X JSON.stringify({main:e._displayed()?.view, glow: fx._glowColor, blobOp: fx._blobs.map(b => b.opacity), drift: !!fx._blobs[0].get_transition('translation-x')})"
shot media-compact
echo "-- album colour glow"; ev "$X e._views.media._applyTint([200, 40, 120]); JSON.stringify(fx._glowColor)"
echo "-- spring open: no width transition, springs running"
ev "$X i.setBarSolid(false); e._userExpanded=true; e._applyState(); JSON.stringify({op: Math.round(i.content.opacity), ty: i.content.translation_y, widthTransition: Boolean(i.get_transition('width')), morph: i._morph.state})"
sleep 0.15; echo "mid-flight (ears hug the island: earL==ix, earR==iRight-1):"; ev "$X const L=i._ears._left, R=i._ears._right; JSON.stringify({w: Math.round(i.width), r: i.style, earL: L.x + L.width - 1, ix: i.x, earR: R.x, iRight: i.x + i.width, earH: L.height, earVis: L.visible, morph: i._morph.state})"
sleep 1.2; ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 1.2
echo "-- warm reopen, timed (frames = width notifies, styles = restyles incl. radius writes, times in ms)"
ev "$X globalThis._diT = {frames: 0, styles: 0, t0: Date.now(), times: [], ids: []}; const T=globalThis._diT; T.ids.push(i.connect('notify::width', () => { T.frames++; T.times.push(Date.now() - T.t0); })); T.ids.push(i.connect('style-changed', () => T.styles++)); e._userExpanded=true; e._applyState(); 'ok'" >/dev/null
sleep 1.3
ev "$X const T=globalThis._diT; T.ids.forEach(id => i.disconnect(id)); const gaps=T.times.slice(1).map((t,k)=>t-T.times[k]); delete globalThis._diT; JSON.stringify({frames: T.frames, styles: T.styles, lastMs: T.times.at(-1), maxGapMs: Math.max(...gaps), times: T.times.join(), op: i.content.opacity, w: Math.round(i.width), h: Math.round(i.height), r: i.style, running: i._morph.running, settled: i._morph.settled})"
shot media-expanded
echo "-- interrupt: close, then reopen mid-flight; velocity carries over (no reset to 0)"
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 0.12
ev "$X const before=i._morph.state.w; e._userExpanded=true; e._applyState(); JSON.stringify({before, after: i._morph.state.w})"
sleep 0.1; shot spring-mid
sleep 1.2; ev "$X JSON.stringify(i._morph.state)"
echo "-- content cross-fade interrupted: the expanded view, fading out, comes back from where it is (op > 0)"
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 0.08
ev "$X const out=i._outgoing.get_child(); const was={op: Math.round(out?.opacity ?? -1), ty: Math.round((out?.translation_y ?? 0)*10)/10}; e._userExpanded=true; e._applyState(); JSON.stringify({outgoingWas: was, backNow: {op: Math.round(i.content.opacity), ty: Math.round(i.content.translation_y*10)/10}})"
sleep 1.2
echo "-- spring nudge: width velocity kick (LIVELY), sweep too"
ev "$X i.nudge(); JSON.stringify({vel: i._morph.state.w.vel, running: i._morph.running, sweep: !!fx._shineHalo.get_transition('translation-x')})"
sleep 1.5; ev "$X JSON.stringify(i._morph.state)"
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 1.2
echo "-- reduced motion: springs jump to target"
ev "$X const S=imports.gi.St.Settings.get(); const g=new imports.gi.Gio.Settings({schema_id:'org.gnome.desktop.interface'}); g.set_boolean('enable-animations', false); 'ok'" >/dev/null; sleep 0.3
ev "$X e._userExpanded=true; e._applyState(); JSON.stringify({w: Math.round(i.width), running: i._morph.running, settled: i._morph.settled})"
ev "$X e._userExpanded=false; e._applyState(); const g=new imports.gi.Gio.Settings({schema_id:'org.gnome.desktop.interface'}); g.set_boolean('enable-animations', true); 'ok'" >/dev/null; sleep 0.5
echo "-- switching spring -> fluid mid-open settles at the open size (expect 340x136, no inline radius)"
ev "$X e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 0.1
ev "$X e._settings.set_string('animation-style','fluid'); 'ok'" >/dev/null; sleep 0.5
ev "$X JSON.stringify({w: Math.round(i.width), h: Math.round(i.height), style: i.style})"
ev "$X e._settings.reset('animation-style'); e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 1.2
echo "-- fluid style (explicit): island eases with expo over 850 ms, spring off"
ev "$X e._settings.set_string('animation-style','fluid'); e._userExpanded=true; e._applyState(); JSON.stringify({morph: i._morph.active, style: i.style, cls: i.has_style_class_name('di-island-spring'), op: Math.round(i.content.opacity), t: i.get_transition('width')?.get_duration()})"
sleep 1.2; ev "$X JSON.stringify({op: i.content.opacity, w: Math.round(i.width), h: Math.round(i.height)})"
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null
sleep 1.2; ev "$X e._settings.reset('animation-style'); JSON.stringify({morph: i._morph.active, cls: i.has_style_class_name('di-island-spring')})"
echo "-- paused: glow fades out, drift stops"
kill $A; sleep 2; ev "$X JSON.stringify({glow: fx._glowColor, drift: !!fx._blobs[0].get_transition('translation-x'), main:e._displayed()?.view})"
echo "-- dashboard open"; ev "$X e._userExpanded=true; e._applyState(); 'ok'" >/dev/null; sleep 1.2; shot dashboard
ev "$X e._userExpanded=false; e._applyState(); 'ok'" >/dev/null; sleep 1
echo "-- default style: hop instead of sweep"
ev "$X e._settings.set_string('animation-style','default'); i.nudge(); JSON.stringify({hop: !!i.get_transition('translation-y'), sweep: !!fx._shineHalo.get_transition('translation-x')})"
ev "$X e._settings.reset('animation-style'); 'ok'" >/dev/null
echo "-- disable mid-morph leaves no island actors and no spring timeline"
ev "$X globalThis._diMorph = i._morph; e._userExpanded=true; e._applyState(); JSON.stringify({running: i._morph.running})"
gnome-extensions disable $U; sleep 0.8
ev "String(Main.layoutManager.uiGroup.get_children().filter(a => a.style_class?.startsWith('di-island')).length)"
ev "const m=globalThis._diMorph; delete globalThis._diMorph; JSON.stringify({driver: m._driver, running: m.running})"
gnome-extensions enable $U; wait_active; sleep 1
