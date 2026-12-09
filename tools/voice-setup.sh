#!/usr/bin/env bash
# One-time setup for the island's voice agent (tools/voice-agent.js).
# Builds whisper.cpp and fetches the speech models into one folder.
# Run by hand; the extension never runs this. Safe to re-run: finished
# pieces are skipped.
#
#   tools/voice-setup.sh            # installs into ~/.local/share/dynamic-island/voice
#   VOICE_DIR=/somewhere tools/voice-setup.sh
#
# Everything comes from the projects' official GitHub / Hugging Face pages
# and is checked against the sizes/hashes pinned below.
set -euo pipefail

DIR="${VOICE_DIR:-$HOME/.local/share/dynamic-island/voice}"

WHISPER_TAG=v1.9.6
WHISPER_COMMIT=96ec4d9823e9d0211944172da35f9f29134af990
WHISPER_MODEL_URL=https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
WHISPER_MODEL_SHA=1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b

PIPER_URL=https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz
PIPER_SIZE=26460462
# The 2023 release publishes no digest; this is the hash of the file as
# downloaded once and checked by size. Empty = size check only.
PIPER_SHA="${PIPER_SHA:-}"

VOICES_BASE=https://huggingface.co/rhasspy/piper-voices/resolve/main
# name|path|sha256 of the .onnx
VOICES=(
  "en_US-lessac-medium|en/en_US/lessac/medium|5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f"
  "hi_IN-pratham-medium|hi/hi_IN/pratham/medium|169964b0871667f6793416d4b35e97357a68ba1ad01df8580c28048989ee7693"
)

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

check_sha() { # file sha
  [ -z "$2" ] && return 0
  local got; got=$(sha256sum "$1" | cut -d' ' -f1)
  [ "$got" = "$2" ] || { rm -f "$1"; die "checksum mismatch for $(basename "$1")"; }
}

fetch() { # url dest [sha]
  [ -s "$2" ] && return 0
  say "Downloading $(basename "$2")"
  curl -fL# --retry 3 --proto '=https' -o "$2.part" "$1"
  mv "$2.part" "$2"
  check_sha "$2" "${3:-}"
}

for c in git cmake g++ make curl sha256sum tar pw-record pw-play claude gjs; do
  command -v "$c" >/dev/null || die "'$c' is not installed"
done

mkdir -p "$DIR"/{bin,models,voices}

# --- whisper.cpp (speech to text) -------------------------------------
if [ ! -x "$DIR/bin/whisper-cli" ]; then
  src=$(mktemp -d)
  trap 'rm -rf "$src"' EXIT
  say "Building whisper.cpp $WHISPER_TAG (takes a few minutes)"
  git -c advice.detachedHead=false clone -q --depth 1 --branch "$WHISPER_TAG" \
    https://github.com/ggml-org/whisper.cpp.git "$src/whisper.cpp"
  [ "$(git -C "$src/whisper.cpp" rev-parse HEAD)" = "$WHISPER_COMMIT" ] \
    || die "whisper.cpp tag $WHISPER_TAG does not point at the pinned commit"
  cmake -S "$src/whisper.cpp" -B "$src/build" -DCMAKE_BUILD_TYPE=Release \
    -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_SDL2=OFF >/dev/null
  cmake --build "$src/build" --target whisper-cli -j"$(nproc)" >/dev/null
  install -m755 "$src/build/bin/whisper-cli" "$DIR/bin/whisper-cli"
  rm -rf "$src"; trap - EXIT
fi

# Reuse OpenWhispr's copy of the same model when it is already on disk.
ow="$HOME/.cache/openwhispr/whisper-models/ggml-small.bin"
if [ ! -s "$DIR/models/ggml-small.bin" ] && [ -s "$ow" ]; then
  say "Using OpenWhispr's ggml-small.bin"
  check_sha "$ow" "$WHISPER_MODEL_SHA"
  ln -s "$ow" "$DIR/models/ggml-small.bin"
fi
fetch "$WHISPER_MODEL_URL" "$DIR/models/ggml-small.bin" "$WHISPER_MODEL_SHA"

# --- Piper (text to speech) --------------------------------------------
if [ ! -x "$DIR/piper/piper" ]; then
  tgz="$DIR/piper.tar.gz"
  fetch "$PIPER_URL" "$tgz" "$PIPER_SHA"
  [ "$(stat -c %s "$tgz")" = "$PIPER_SIZE" ] || { rm -f "$tgz"; die "piper download has the wrong size"; }
  say "Piper archive sha256: $(sha256sum "$tgz" | cut -d' ' -f1)"
  tar -xzf "$tgz" -C "$DIR"
  rm -f "$tgz"
fi

for v in "${VOICES[@]}"; do
  IFS='|' read -r name path sha <<<"$v"
  fetch "$VOICES_BASE/$path/$name.onnx" "$DIR/voices/$name.onnx" "$sha"
  fetch "$VOICES_BASE/$path/$name.onnx.json" "$DIR/voices/$name.onnx.json"
done

say "Done. Voice files in $DIR ($(du -sh "$DIR" | cut -f1))"
