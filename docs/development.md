# Notchbar: technical documentation

For installing and using Notchbar, see the [README](../README.md). This page is for working on
the code: how it is put together, how to run and test it, and how releases are made.

- [Architecture](#architecture)
- [Development](#development)
  - [Releasing](#releasing)
- [Contributing](#contributing)

## Architecture

<img src="media/architecture.svg" alt="Providers push activities into a priority queue, and the island renders the highest one" width="900">

Providers collect data and push activities into a priority queue. The island renders the
highest-priority activity with the matching view. A provider never touches the UI, and a view
never talks to D-Bus. Everything created in `enable()` is undone in `disable()`.

```
extension.js        enable()/disable(); wires providers, queue and views together
prefs.js, prefs/    Adwaita settings window (Island, Extras, Desktop pages)
core/               activity queue, signal tracking, alerts, extras wiring
providers/          MPRIS, OSD, tasks D-Bus service, OTP, sysmon, notifications, power, ...
ui/                 the island, split pill, notch ears, effects
ui/views/           one view per activity, plus the dashboard tabs
tweaks/             optional shell tweaks, each undone on disable
tools/              shell hook, `island` CLI, AI popup, voice agent (separate processes)
schemas/            GSettings schema
tests/nested/       headless GNOME Shell test scripts
```

The task service is exported on the session bus as `io.github.snehangshu2002.DynamicIsland` at
`/io/github/snehangshu2002/DynamicIsland/Tasks`, with `Start(id, command)`,
`Progress(id, fraction)` and `Finish(id, exitCode, durationSec)`. Any tool can call it:

```bash
gdbus call --session -d io.github.snehangshu2002.DynamicIsland \
  -o /io/github/snehangshu2002/DynamicIsland/Tasks \
  -m io.github.snehangshu2002.DynamicIsland.Tasks.Finish my-job 0 95.0
```

## Development

```bash
glib-compile-schemas schemas/
ln -s "$PWD" ~/.local/share/gnome-shell/extensions/notchbar@snehangshu2002.github.io
journalctl -f -o cat /usr/bin/gnome-shell      # logs
```

Tests run in a throwaway headless GNOME Shell with temporary config folders, so your real session
and settings are never touched:

```bash
tests/nested/run.sh tests/nested/t_taskview.sh
```

Run test scripts one at a time. `tests/nested/try.sh` opens a visible nested session for looking at
the island by hand.

To build the same zip locally, for testing an install by hand:

```bash
gnome-extensions pack --force --extra-source=ui --extra-source=providers --extra-source=core \
  --extra-source=tweaks --extra-source=prefs --extra-source=tools \
  --extra-source=icons --extra-source=LICENSE
```

### Releasing

Releases are built and published by the [Release workflow](../.github/workflows/release.yml), not by
hand. Pushing a version tag:

1. checks that the tag matches `version-name` in `metadata.json`,
2. validates the settings schema and builds `notchbar@snehangshu2002.github.io.shell-extension.zip`,
3. attaches the zip to a GitHub release,

It does not upload to extensions.gnome.org; releases are GitHub-only for now. Tag only real releases.

To make a release:

1. Bump `"version-name"` in `metadata.json` (for example to `0.1.2`), then commit and push:

   ```bash
   git commit -am "Bump version to 0.1.2" && git push
   ```

2. Tag that commit with the same version and push the tag:

   ```bash
   git tag v0.1.2 && git push origin v0.1.2
   ```

3. Watch the run in the repo's **Actions** tab. If the tag and `version-name` don't match, it stops
   before building anything. Bump the version, then move the tag to the new commit:

   ```bash
   git push origin :refs/tags/v0.1.2 && git tag -f v0.1.2 && git push origin v0.1.2
   ```

To submit a build to extensions.gnome.org, run the workflow by hand from the **Actions** tab with
**publish** ticked. Only do this for a build meant for EGO review: every upload is a new version in
the review queue. It needs two repository secrets, `EGO_USERNAME` and `EGO_PASSWORD` (your
extensions.gnome.org login); without them the upload is skipped. The upload agrees to
extensions.gnome.org's upload terms, as ticking the boxes on its upload page does.

To build the zip in CI without publishing, run the workflow by hand and leave **publish** unticked.

## Contributing

Please keep changes small (one provider or view at a time), follow the
conventions in [CLAUDE.md](../CLAUDE.md), and run the relevant test scripts before opening a pull
request.
