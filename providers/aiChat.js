import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';

export const POPUP_APP_ID = 'io.github.snehangshu2002.DynamicIsland.AiPopup';
const CLI_TIMEOUT_SEC = 120;
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENAI_API = 'https://api.openai.com/v1/chat/completions';

// AI chat without the Shell ever holding a login: the web popup is a separate GTK process
// (tools/ai-popup.js) with its own persistent WebKit session, the CLI backends run the
// user's own `gemini` / `ollama`, and the API backend is only used if the user stored a key.
// No UI here. Prompts and replies are never logged.
export class AiChatProvider {
    constructor(settings, toolPath) {
        this._settings = settings;
        this._toolPath = toolPath;
        this._popup = null;
        this._popupCancellable = null;
        this._onPopupChanged = null;
        this._job = null; // {proc|session, cancellable, timeoutId}
    }

    set onPopupChanged(cb) {
        this._onPopupChanged = cb;
    }

    get popupRunning() {
        return this._popup !== null;
    }

    get popupPid() {
        const id = this._popup?.get_identifier();
        return id ? Number(id) : 0;
    }

    // Which inline backends exist on this machine right now.
    detect() {
        return {
            gemini: GLib.find_program_in_path('gemini') !== null,
            ollama: GLib.find_program_in_path('ollama') !== null,
            geminiKey: this._settings.get_string('ai-gemini-api-key') !== '',
            openaiKey: this._settings.get_string('ai-openai-api-key') !== '',
        };
    }

    togglePopup(service = null) {
        if (this._popup)
            this.stopPopup();
        else
            this.startPopup(service);
    }

    startPopup(service = null) {
        if (this._popup)
            return;
        const gjs = GLib.find_program_in_path('gjs');
        if (!gjs) {
            console.warn('dynamic-island: gjs not found; AI popup unavailable');
            return;
        }
        const svc = service ?? this._settings.get_string('ai-web-service');
        let proc;
        try {
            proc = Gio.Subprocess.new([gjs, '-m', this._toolPath, '--service', svc], Gio.SubprocessFlags.NONE);
        } catch (e) {
            console.warn(`dynamic-island: could not start the AI popup: ${e.message}`);
            return;
        }
        this._popup = proc;
        this._popupCancellable = new Gio.Cancellable();
        proc.wait_async(this._popupCancellable, (p, res) => {
            try {
                p.wait_finish(res);
            } catch {
                return; // cancelled by stopPopup/destroy
            }
            if (this._popup !== p)
                return;
            this._popup = null;
            this._popupCancellable = null;
            this._onPopupChanged?.(false);
        });
        this._onPopupChanged?.(true);
    }

    stopPopup() {
        const proc = this._popup;
        if (!proc)
            return;
        this._popup = null;
        this._popupCancellable?.cancel();
        this._popupCancellable = null;
        proc.force_exit();
        this._onPopupChanged?.(false);
    }

    // backend: 'cli' or 'api'. done(error|null, text|null). One question at a time: a new one
    // cancels the previous.
    ask(prompt, backend, done) {
        this.cancel();
        try {
            if (backend === 'api')
                this._askApi(prompt, done);
            else
                this._askCli(prompt, done);
        } catch (e) {
            done(e.message, null);
        }
    }

    _askCli(prompt, done) {
        let argv;
        const gemini = GLib.find_program_in_path('gemini');
        const ollama = GLib.find_program_in_path('ollama');
        if (gemini)
            argv = [gemini, '-p', prompt];
        else if (ollama)
            argv = [ollama, 'run', this._settings.get_string('ai-ollama-model'), prompt];
        else
            throw new Error('No gemini or ollama command found. Install one, or use Web Popout.');

        const proc = Gio.Subprocess.new(argv,
            Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
        const cancellable = new Gio.Cancellable();
        const job = {proc, cancellable, timeoutId: 0};
        job.timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, CLI_TIMEOUT_SEC, () => {
            job.timeoutId = 0;
            proc.force_exit();
            return GLib.SOURCE_REMOVE;
        });
        this._job = job;
        // stdin is closed straight away so a CLI that waits for input can't hang.
        proc.communicate_utf8_async('', cancellable, (p, res) => {
            if (this._job !== job)
                return;
            this._finishJob();
            try {
                const [, out, err] = p.communicate_utf8_finish(res);
                if (p.get_successful())
                    done(null, (out ?? '').trim());
                else
                    done(`${GLib.path_get_basename(argv[0])} failed (exit ${p.get_exit_status()})${err ? `: ${err.trim().split('\n').pop()}` : ''}`, null);
            } catch (e) {
                done(e.message, null);
            }
        });
    }

    _askApi(prompt, done) {
        const geminiKey = this._settings.get_string('ai-gemini-api-key');
        const openaiKey = this._settings.get_string('ai-openai-api-key');
        let msg, read;
        if (geminiKey) {
            const model = encodeURIComponent(this._settings.get_string('ai-gemini-model'));
            msg = Soup.Message.new('POST', `${GEMINI_API}/${model}:generateContent`);
            msg.request_headers.append('x-goog-api-key', geminiKey);
            this._setJson(msg, {contents: [{parts: [{text: prompt}]}]});
            read = j => j?.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
        } else if (openaiKey) {
            msg = Soup.Message.new('POST', OPENAI_API);
            msg.request_headers.append('Authorization', `Bearer ${openaiKey}`);
            this._setJson(msg, {
                model: this._settings.get_string('ai-openai-model'),
                messages: [{role: 'user', content: prompt}],
            });
            read = j => j?.choices?.[0]?.message?.content ?? '';
        } else {
            throw new Error('No API key set. Add one in Preferences → Extras, or use another backend.');
        }
        const session = new Soup.Session({timeout: CLI_TIMEOUT_SEC});
        const cancellable = new Gio.Cancellable();
        const job = {session, cancellable, timeoutId: 0};
        this._job = job;
        session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable, (s, res) => {
            if (this._job !== job)
                return;
            this._finishJob();
            try {
                const bytes = s.send_and_read_finish(res);
                const json = JSON.parse(new TextDecoder().decode(bytes.get_data()) || '{}');
                if (msg.get_status() !== Soup.Status.OK)
                    throw new Error(json?.error?.message ?? `HTTP ${msg.get_status()}`);
                done(null, read(json).trim());
            } catch (e) {
                done(e.message, null);
            }
        });
    }

    _setJson(msg, body) {
        msg.set_request_body_from_bytes('application/json',
            new GLib.Bytes(new TextEncoder().encode(JSON.stringify(body))));
    }

    _finishJob() {
        const job = this._job;
        this._job = null;
        if (job?.timeoutId)
            GLib.source_remove(job.timeoutId);
        return job;
    }

    get busy() {
        return this._job !== null;
    }

    cancel() {
        const job = this._finishJob();
        if (!job)
            return;
        job.cancellable.cancel();
        job.proc?.force_exit();
        job.session?.abort();
    }

    destroy() {
        this._onPopupChanged = null;
        this.cancel();
        this.stopPopup();
        this._settings = null;
    }
}
