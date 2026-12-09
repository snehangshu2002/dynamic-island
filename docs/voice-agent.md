# Voice agent

Talk to the island and Claude Code does the work. Press the shortcut (default
**Super+Alt+Space**; Super+Space and Super+Shift+Space are GNOME's input-source switch), speak in
English, Hindi or Bengali, and press it again. The island shows each step:

**listening → transcribing → thinking (elapsed time, current tool) → speaking → reply**.

Pressing the shortcut while it is working cancels it.

## Pipeline

```
pw-record 16 kHz mono WAV (max 30 s)
 → whisper-cli -m ggml-small.bin -l auto        speech to text, language detected
 → claude -p "<text>" --output-format stream-json --verbose
          [--resume <session>]                  same conversation if used in the last 10 min
          --append-system-prompt "...1-2 sentences, same language..."
 → piper (en_US-lessac / hi_IN-pratham) → pw-play
```

- Claude runs in `<voice dir>/workspace`, so `--resume` only ever picks up voice sessions and never
  one of your other Claude Code sessions.
- Bengali (and any other language) replies are shown on the island only. Piper has no Bengali
  voice.
- **Permissions:** no permission flags are passed, so your normal Claude Code settings apply. In
  `-p` mode a tool that would ask is denied instead; the island then shows "Needed permission:
  <tool>". Add the tools you want it to use freely to your Claude Code allow list.

## Parts

| File | Role |
|---|---|
| `tools/voice-setup.sh` | One-time: builds whisper.cpp v1.9.6 and downloads the whisper small model, Piper and two voices. Checks hashes. |
| `tools/voice-agent.js` | Separate GJS process that runs the pipeline. `--cli` lets you try it in a terminal (Enter toggles). |
| `providers/voice.js` | Starts the agent on the first shortcut press, binds the shortcut, turns states into the `voice` activity (priority `VOICE` 45). |
| `ui/views/voiceView.js` | Pulsing mic, spinner + elapsed time, reply text. |

## Protocol (provider ↔ agent)

- **To the agent:** `SIGUSR1` = toggle, `SIGUSR2` = cancel. With `--cli`, stdin lines `toggle`,
  `cancel` and `quit` do the same.
  - The provider waits for `ready` before sending a signal, because until then SIGUSR1 would kill
    the agent.
  - Signals are used instead of writing to stdin because GJS 1.80 warns whenever the Shell writes
    to a subprocess pipe.
- **stdin:** an unused pipe. The agent exits when it closes, so it can't outlive the Shell.
- **From the agent:** one JSON object per line:
  - `{"state":"ready","version":"1"}`
  - `{"state":"listening"}`, `{"state":"transcribing"}`
  - `{"state":"thinking","heard":"…","lang":"hi"}`, then `{"state":"thinking","tool":"Bash"}` once per tool call
  - `{"state":"speaking","text":"…","lang":"en","denied":[]}`
  - `{"state":"done","text":"…","lang":"en","denied":["Write"]}`
  - `{"state":"error","msg":"…"}`
  - `{"state":"idle"}` (cancelled)

## Privacy

- Audio stays on the machine. Temporary WAVs live under `$XDG_RUNTIME_DIR` and are deleted as soon
  as they are used.
- The transcribed text is sent to Anthropic by `claude -p`; that is the only network use.
- Transcripts and replies are never logged by the extension or the agent.
- Claude Code keeps its own session history for the voice workspace, the same as for any other
  folder.

## Setup

```bash
tools/voice-setup.sh                                   # → ~/.local/share/dynamic-island/voice
VOICE_DIR=/somewhere/else tools/voice-setup.sh          # then set "Voice files folder" in prefs
```

Disk: about 0.65 GB (whisper small 488 MB, Piper 26 MB, two voices 63 MB each, whisper-cli 3 MB).
RAM: about 0.6 GB while transcribing and 0.1 GB while speaking. Nothing stays loaded between
commands except the small agent process.

## Later

- Stop recording automatically after silence.
- Island confirm buttons for permission prompts (`claude --permission-prompt-tool`).
- A Bengali voice.
