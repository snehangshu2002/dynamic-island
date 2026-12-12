import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

// Preferences rows bound to GSettings keys, shared by the prefs pages.
export function makeRows(settings) {
    const group = (page, title, description = null) => {
        const g = new Adw.PreferencesGroup({title, description});
        page.add(g);
        return g;
    };

    const addSwitch = (target, key, title, subtitle = null) => {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        target.add(row);
        return row;
    };

    // choices: [[settingValue, label], ...]
    const addCombo = (target, key, title, subtitle, choices) => {
        const row = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new(choices.map(([, label]) => label))});
        const sync = () => {
            row.selected = Math.max(0, choices.findIndex(([id]) => id === settings.get_string(key)));
        };
        sync();
        const cid = settings.connect(`changed::${key}`, sync);
        row.connect('destroy', () => settings.disconnect(cid));
        row.connect('notify::selected', () => {
            const id = choices[row.selected]?.[0];
            if (id && id !== settings.get_string(key))
                settings.set_string(key, id);
        });
        target.add(row);
        return row;
    };

    const addSpin = (target, key, title, subtitle, max, min = 0) => {
        const row = new Adw.SpinRow({
            title,
            subtitle,
            adjustment: new Gtk.Adjustment({lower: min, upper: max, step_increment: 1}),
        });
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        target.add(row);
        return row;
    };

    const addEntry = (target, key, title, password = false) => {
        const row = password ? new Adw.PasswordEntryRow({title}) : new Adw.EntryRow({title});
        settings.bind(key, row, 'text', Gio.SettingsBindFlags.DEFAULT);
        target.add(row);
        return row;
    };

    return {group, addSwitch, addCombo, addSpin, addEntry};
}
