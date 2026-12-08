# Dynamic Island for GNOME (working title)

A pill-shaped island at the top-center of the screen for media, OSD pop-ups,
**developer task alerts** and **one-tap phone OTP copy** (via GSConnect).

Status: scaffolding. Targets GNOME Shell 46 (ESM extensions), Wayland first.

## Develop

```bash
glib-compile-schemas schemas/
ln -s "$PWD" ~/.local/share/gnome-shell/extensions/dynamic-island@snehangshu2002.github.io
dbus-run-session -- gnome-shell --nested --wayland
# in the nested session's terminal:
gnome-extensions enable dynamic-island@snehangshu2002.github.io
```

See `CLAUDE.md` for architecture, conventions and the MVP plan.

## License

GPL-2.0-or-later
