// Stand-in for tools/voice-agent.js in t_voice.sh: same JSON-lines protocol, scripted replies,
// no microphone, whisper or claude. Writes its pid so the test can check it dies on disable.
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import GLibUnix from 'gi://GLibUnix';

const out = new GioUnix.OutputStream({fd: 1, closeFd: false});
const emit = o => { out.write_all(new TextEncoder().encode(`${JSON.stringify(o)}\n`), null); out.flush(null); };
GLib.file_set_contents(`${GLib.get_user_runtime_dir()}/fake-voice.pid`, String(new Gio.Credentials().get_unix_pid()));
let state = 'idle';
const timers = [];
const later = (ms, o) => timers.push(GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { emit(o); if (o.state === 'done') state = 'idle'; return GLib.SOURCE_REMOVE; }));
const loop = new GLib.MainLoop(null, false);
const input = new Gio.DataInputStream({base_stream: new GioUnix.InputStream({fd: 0, closeFd: false})});
const onCmd = line => {
    if (line === 'toggle' && state === 'idle') { state = 'listening'; emit({state}); }
    else if (line === 'toggle' && state === 'listening') {
        state = 'busy'; emit({state: 'transcribing'});
        later(300, {state: 'thinking', heard: 'what time is it', lang: 'en'});
        later(600, {state: 'thinking', tool: 'Bash'});
        later(1500, {state: 'done', text: 'It is ten past eleven.', lang: 'en', denied: ['Write']});
    } else if (line === 'toggle' || line === 'cancel') {
        timers.splice(0).forEach(id => GLib.source_remove(id)); state = 'idle'; emit({state});
    }
};
GLibUnix.signal_add_full(0, 10, () => { onCmd('toggle'); return true; });
GLibUnix.signal_add_full(0, 12, () => { onCmd('cancel'); return true; });
const read = () => input.read_line_async(0, null, (s, r) => {
    const [line] = s.read_line_finish_utf8(r);
    if (line === null) { loop.quit(); return; }
    onCmd(line);
    read();
});
emit({state: 'ready', version: 'fake'});
read();
loop.run();
