# Voice agent provider + view, driven by a fake agent (no mic/whisper/claude needed).
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj;'
FAKE="$PWD/tests/nested/fake_voice_agent.js"
voice="$X JSON.stringify(e._queue.all.filter(a=>a.id==='voice').map(a=>[a.priority, a.data.state, a.data.heard ?? null, a.data.tool ?? null, a.data.text ?? null, a.sticky]))"
view="$X const v=e._views.voice; JSON.stringify([v._compactLabel.text, v._title.text, v._detail.text, v.autoExpand])"
bound="$X String(Boolean(Main.wm._allowedKeybindings?.['voice-shortcut']))"
alive() { p=$(cat "$XDG_RUNTIME_DIR/fake-voice.pid" 2>/dev/null); [ -n "$p" ] && kill -0 "$p" 2>/dev/null && echo "agent alive" || echo "agent gone"; }
gnome-extensions enable $U; wait_active; sleep 1
echo "-- off by default: no shortcut, toggle does nothing"; ev "$bound"; ev "$X e._voice.toggle(); String(e._voice.running)"
ev "$X e._voice._toolPath='$FAKE'; e._settings.set_boolean('enable-voice-agent', true); 'on'"
echo "-- on: shortcut bound"; ev "$bound"
echo "-- toggle: listening"; ev "$X e._voice.toggle(); 'toggled'"; sleep 0.8; ev "$voice"; ev "$view"; alive
echo "-- toggle again: transcribing -> thinking with tool"; ev "$X e._voice.toggle(); 'toggled'"; sleep 0.9; ev "$voice"; ev "$view"
sleep 1.2; echo "-- done: reply, denied tool, auto-expand, not sticky"; ev "$voice"; ev "$view"
echo "-- cancel while busy removes it"; ev "$X e._voice.toggle(); 'go'"; sleep 0.4; ev "$X e._voice.toggle(); 'stop'"; sleep 0.5; ev "$X e._voice.toggle(); 'cancel'"; sleep 0.6; ev "$voice"
echo "-- setting off kills agent + unbinds"; ev "$X e._settings.set_boolean('enable-voice-agent', false); 'off'"; sleep 0.5; ev "$bound"; alive
echo "-- disable while running"; ev "$X e._settings.set_boolean('enable-voice-agent', true); e._voice._toolPath='$FAKE'; e._voice.toggle(); 'started'"; sleep 0.8; alive
gnome-extensions disable $U; sleep 1; alive; ev "String(Boolean(Main.wm._allowedKeybindings?.['voice-shortcut']))"
gnome-extensions enable $U; wait_active; sleep 0.5; ev "$X e._settings.set_boolean('enable-voice-agent', false); 'reset'"
