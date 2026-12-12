// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

// GNOME's own shortcut lists. On GNOME 50 and 51 (checked 50.6, 51.1) a GNOME shortcut wins over an
// extension's binding of the same keys; on 46–49 the extension's won.
const SCHEMAS = [
    'org.gnome.shell.keybindings',
    'org.gnome.desktop.wm.keybindings',
    'org.gnome.mutter.keybindings',
    'org.gnome.mutter.wayland.keybindings',
    'org.gnome.settings-daemon.plugins.media-keys',
];

function parse(accel) {
    const [ok, key, mods] = Gtk.accelerator_parse(accel ?? '');
    return ok && key ? `${key}:${mods}` : null;
}

/** Names of GNOME actions whose current shortcut is the same keys as `accel`. */
export function gnomeConflicts(accel) {
    const want = parse(accel);
    if (!want)
        return [];
    const source = Gio.SettingsSchemaSource.get_default();
    const found = [];
    for (const id of SCHEMAS) {
        const schema = source.lookup(id, true);
        if (!schema)
            continue;
        const settings = new Gio.Settings({settings_schema: schema});
        for (const name of schema.list_keys()) {
            const key = schema.get_key(name);
            if (key.get_value_type().dup_string() !== 'as')
                continue;
            if (settings.get_strv(name).some(a => parse(a) === want))
                found.push(key.get_summary() || name);
        }
    }
    return found;
}
