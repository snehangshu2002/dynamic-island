#!/usr/bin/env -S gjs -m
// Voice agent for the Dynamic Island: record → whisper.cpp → `claude -p` → Piper → speakers.
// A separate process so speech recognition and the agent never run inside gnome-shell.
//
//   voice-agent.js [--dir DIR] [--no-speak] [--cli]
//   voice-agent.js [--dir DIR] --file speech.wav   run once on a recording (testing), then exit
//   voice-agent.js --version
//
// Protocol (docs/voice-agent.md): SIGUSR1 = toggle, SIGUSR2 = cancel (also `toggle`, `cancel`,
// `quit` lines on stdin); one JSON state per stdout line, `ready` first. With --cli an empty line also toggles, for trying it in a
// terminal. It exits when stdin closes, so it can't outlive the extension that spawned it.
// Audio, transcripts and replies are never logged; temporary WAVs are deleted at once.

import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import GLibUnix from 'gi://GLibUnix';
import System from 'system';

const VERSION = '1';
const MAX_RECORD_SEC = 30;
const CLAUDE_TIMEOUT_SEC = 300;
const RESUME_WINDOW_US = 10 * 60 * 1e6;
const MAX_SPOKEN_CHARS = 400;
const VOICES = {en: 'en_US-lessac-medium', hi: 'hi_IN-pratham-medium'};
const SYSTEM_PROMPT = [
    'You are running as a voice assistant on the user\'s GNOME desktop.',
    'Their request was spoken and transcribed by speech recognition, so it may contain mistakes; infer what they meant.',
    'Do what they ask with your tools when it needs action.',
    'Your final reply is read aloud: 1-2 short sentences of plain text, no markdown, lists or code blocks,',
    'in the same language they spoke',
].join(' ');

const args = System.programArgs ?? ARGV;
if (args.includes('--version')) {
    print(`voice-agent ${VERSION}`);
    System.exit(0);
}
const argAfter = flag => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
const DIR = argAfter('--dir') || GLib.build_filenamev([GLib.get_user_data_dir(), 'dynamic-island', 'voice']);
const CLI = args.includes('--cli');
const SPEAK = !args.includes('--no-speak');
const FILE = argAfter('--file');

const out = new GioUnix.OutputStream({fd: 1, closeFd: false});
function emit(state, extra = {}) {
    const line = `${JSON.stringify({state, ...extra})}\n`;
    try {
        out.write_all(new TextEncoder().encode(line), null);
        out.flush(null);
    } catch {
        loop.quit(); // parent gone
    }
}

function findClaude() {
    const home = GLib.get_home_dir();
    // gnome-shell's PATH usually lacks ~/.local/bin, where the native installer puts claude.
    for (const p of [GLib.find_program_in_path('claude'), `${home}/.local/bin/claude`, `${home}/.claude/local/claude`]) {
        if (p && GLib.file_test(p, GLib.FileTest.IS_EXECUTABLE))
            return p;
    }
    return null;
}

const paths = {
    whisper: `${DIR}/bin/whisper-cli`,
    model: `${DIR}/models/ggml-small.bin`,
    piper: `${DIR}/piper/piper`,
    workspace: `${DIR}/workspace`,
    tmp: GLib.build_filenamev([GLib.get_user_runtime_dir(), `dynamic-island-voice-${new Date().getTime()}`]),
};
GLib.mkdir_with_parents(paths.workspace, 0o700);
GLib.mkdir_with_parents(paths.tmp, 0o700);

const rm = p => { try { Gio.File.new_for_path(p).delete(null); } catch {} };

// Runs argv; resolves with [stdout, stderr]. Rejects on non-zero exit or when cancelled.
function run(argv, {stdin = null, cwd = null, onLine = null, timeoutSec = 0} = {}) {
    return new Promise((resolve, reject) => {
        const launcher = new Gio.SubprocessLauncher({
            // stdin defaults to /dev/null: claude -p would otherwise read our command pipe.
            // A streamed child's stderr is dropped so a full pipe can't stall it.
            flags: Gio.SubprocessFlags.STDOUT_PIPE |
                (onLine ? Gio.SubprocessFlags.STDERR_SILENCE : Gio.SubprocessFlags.STDERR_PIPE) |
                (stdin !== null ? Gio.SubprocessFlags.STDIN_PIPE : 0),
        });
        if (cwd)
            launcher.set_cwd(cwd);
        const proc = launcher.spawnv(argv);
        job.proc = proc;
        let timer = 0;
        if (timeoutSec) {
            timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, timeoutSec, () => {
                timer = 0;
                proc.force_exit();
                return GLib.SOURCE_REMOVE;
            });
        }
        const finish = (ok, a, b) => {
            if (timer)
                GLib.source_remove(timer);
            if (job.proc === proc)
                job.proc = null;
            ok ? resolve(a) : reject(b);
        };
        const fail = errText => new Error(`${GLib.path_get_basename(argv[0])} failed` +
            `${proc.get_if_signaled() ? ' (stopped)' : ` (exit ${proc.get_exit_status()})`}` +
            `${errText ? `: ${errText.trim().split('\n').pop()}` : ''}`);
        if (!onLine) {
            proc.communicate_utf8_async(stdin, null, (p, res) => {
                try {
                    const [, o, e] = p.communicate_utf8_finish(res);
                    p.get_successful() ? finish(true, [o ?? '', e ?? '']) : finish(false, null, fail(e));
                } catch (e) {
                    finish(false, null, e);
                }
            });
            return;
        }
        // Streaming stdout line by line (claude's stream-json).
        const data = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
        const next = () => data.read_line_async(GLib.PRIORITY_DEFAULT, null, (s, res) => {
            let line;
            try {
                [line] = s.read_line_finish_utf8(res);
            } catch {
                line = null;
            }
            if (line !== null) {
                onLine(line);
                next();
                return;
            }
            proc.wait_async(null, p => (p.get_successful() ? finish(true, ['', '']) : finish(false, null, fail(''))));
        });
        next();
    });
}

// The single in-flight pipeline. `gen` changes on cancel so stale awaits stop quietly.
const job = {state: 'idle', proc: null, recorder: null, recordTimer: 0, gen: 0};
const session = {id: null, lastUs: 0};

function cancel() {
    job.gen++;
    if (job.recordTimer)
        GLib.source_remove(job.recordTimer);
    job.recordTimer = 0;
    job.recorder?.force_exit();
    job.recorder = null;
    job.proc?.force_exit();
    job.proc = null;
    if (job.state !== 'idle') {
        job.state = 'idle';
        emit('idle');
    }
}

function toggle() {
    if (job.state === 'listening')
        stopRecording();
    else if (job.state === 'idle')
        startRecording();
    else
        cancel(); // pressing the key while it works stops it
}

function startRecording() {
    for (const [what, p] of [['whisper-cli', paths.whisper], ['speech model', paths.model]]) {
        if (!GLib.file_test(p, GLib.FileTest.EXISTS)) {
            emit('error', {msg: `${what} missing — run tools/voice-setup.sh`});
            return;
        }
    }
    const wav = `${paths.tmp}/in.wav`;
    rm(wav);
    let rec;
    try {
        rec = Gio.Subprocess.new(['pw-record', '--rate', '16000', '--channels', '1', '--format', 's16', wav],
            Gio.SubprocessFlags.STDERR_SILENCE);
    } catch (e) {
        emit('error', {msg: `could not record: ${e.message}`});
        return;
    }
    job.recorder = rec;
    job.state = 'listening';
    const gen = job.gen;
    emit('listening');
    job.recordTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, MAX_RECORD_SEC, () => {
        job.recordTimer = 0;
        stopRecording();
        return GLib.SOURCE_REMOVE;
    });
    rec.wait_async(null, () => {
        if (gen === job.gen && job.state === 'transcribing')
            pipeline(wav, gen).catch(e => fail(e, gen));
    });
}

function stopRecording() {
    if (job.recordTimer)
        GLib.source_remove(job.recordTimer);
    job.recordTimer = 0;
    job.state = 'transcribing';
    emit('transcribing');
    // SIGINT lets pw-record finish the WAV header; its exit starts the pipeline.
    job.recorder?.send_signal(2);
    job.recorder = null;
}

function fail(e, gen) {
    if (gen !== job.gen)
        return;
    job.state = 'idle';
    emit('error', {msg: e.message});
}

async function pipeline(wav, gen) {
    const {text, lang} = await transcribe(wav);
    rm(wav);
    if (gen !== job.gen)
        return;
    if (!text) {
        job.state = 'idle';
        emit('error', {msg: 'Didn\'t catch that'});
        return;
    }
    job.state = 'thinking';
    emit('thinking', {heard: text, lang});
    const {reply, denied} = await askClaude(text, lang, gen);
    if (gen !== job.gen)
        return;
    const voice = VOICES[lang];
    if (SPEAK && voice && reply && GLib.file_test(paths.piper, GLib.FileTest.IS_EXECUTABLE)) {
        job.state = 'speaking';
        emit('speaking', {text: reply, lang, denied});
        await speak(reply, voice).catch(() => {}); // a silent reply still shows on the island
        if (gen !== job.gen)
            return;
    }
    job.state = 'idle';
    emit('done', {text: reply, lang, denied});
}

async function transcribe(wav) {
    const base = `${paths.tmp}/in`;
    const threads = String(Math.min(8, GLib.get_num_processors()));
    await run([paths.whisper, '-m', paths.model, '-l', 'auto', '-t', threads, '-np', '-nt', '-oj', '-of', base, '-f', wav]);
    try {
        const [, bytes] = GLib.file_get_contents(`${base}.json`);
        const json = JSON.parse(new TextDecoder().decode(bytes));
        const text = (json.transcription ?? []).map(s => s.text).join(' ').replace(/\s+/g, ' ').trim();
        // whisper marks silence/noise as "[BLANK_AUDIO]", "(music)" and similar.
        const clean = text.replace(/[[(][^\])]*[\])]/g, '').trim();
        return {text: clean, lang: json.result?.language ?? 'en'};
    } finally {
        rm(`${base}.json`);
    }
}

async function askClaude(text, lang, gen) {
    const claude = findClaude();
    if (!claude)
        throw new Error('claude command not found');
    const argv = [claude, '-p', '--output-format', 'stream-json', '--verbose',
        '--append-system-prompt', `${SYSTEM_PROMPT} (detected language code: ${lang}).`];
    const now = GLib.get_monotonic_time();
    if (session.id && now - session.lastUs < RESUME_WINDOW_US)
        argv.push('--resume', session.id);
    // After `--` so a transcript starting with "-" isn't read as an option.
    argv.push('--', text);
    let reply = '', denied = [], isError = false;
    await run(argv, {
        cwd: paths.workspace,
        timeoutSec: CLAUDE_TIMEOUT_SEC,
        onLine: line => {
            let ev;
            try {
                ev = JSON.parse(line);
            } catch {
                return;
            }
            if (ev.session_id)
                session.id = ev.session_id;
            if (ev.type === 'assistant' && gen === job.gen) {
                for (const c of ev.message?.content ?? []) {
                    if (c.type === 'tool_use')
                        emit('thinking', {tool: c.name});
                }
            } else if (ev.type === 'result') {
                reply = String(ev.result ?? '').trim();
                isError = Boolean(ev.is_error);
                denied = [...new Set((ev.permission_denials ?? []).map(d => d.tool_name))];
            }
        },
    });
    session.lastUs = GLib.get_monotonic_time();
    if (isError)
        throw new Error(reply || 'Claude reported an error');
    return {reply, denied};
}

async function speak(text, voice) {
    const wav = `${paths.tmp}/out.wav`;
    let said = text.replace(/[*_`#>|]/g, '').replace(/\s+/g, ' ').trim();
    if (said.length > MAX_SPOKEN_CHARS)
        said = `${said.slice(0, MAX_SPOKEN_CHARS).replace(/\s\S*$/, '')}…`;
    try {
        await run([paths.piper, '--model', `${DIR}/voices/${voice}.onnx`, '--output_file', wav, '--quiet'], {stdin: said});
        await run(['pw-play', wav]);
    } finally {
        rm(wav);
    }
}

// --- stdin commands -----------------------------------------------------------------------
const loop = new GLib.MainLoop(null, false);
const input = new Gio.DataInputStream({base_stream: new GioUnix.InputStream({fd: 0, closeFd: false})});
function readCommand() {
    input.read_line_async(GLib.PRIORITY_DEFAULT, null, (s, res) => {
        let line;
        try {
            [line] = s.read_line_finish_utf8(res);
        } catch {
            line = null;
        }
        if (line === null) { // parent closed the pipe
            loop.quit();
            return;
        }
        const cmd = line.trim();
        if (cmd === 'toggle' || (CLI && cmd === ''))
            toggle();
        else if (cmd === 'cancel')
            cancel();
        else if (cmd === 'quit') {
            loop.quit();
            return;
        }
        readCommand();
    });
}

if (CLI)
    printerr('voice-agent: press Enter to start/stop talking, "cancel" to stop, Ctrl+D to quit');
GLibUnix.signal_add_full(GLib.PRIORITY_DEFAULT, 10, () => { toggle(); return GLib.SOURCE_CONTINUE; });
GLibUnix.signal_add_full(GLib.PRIORITY_DEFAULT, 12, () => { cancel(); return GLib.SOURCE_CONTINUE; });
emit('ready', {version: VERSION});
if (FILE) {
    // Copy so the pipeline's clean-up never deletes the caller's file.
    Gio.File.new_for_path(FILE).copy(Gio.File.new_for_path(`${paths.tmp}/in.wav`), Gio.FileCopyFlags.OVERWRITE, null, null);
    job.state = 'transcribing';
    emit('transcribing');
    pipeline(`${paths.tmp}/in.wav`, job.gen).catch(e => fail(e, job.gen)).finally(() => loop.quit());
} else {
    readCommand();
}
loop.run();
cancel();
for (const f of ['in.wav', 'in.json', 'out.wav'])
    rm(`${paths.tmp}/${f}`);
rm(paths.tmp);
