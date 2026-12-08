import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class DynamicIslandPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({title: 'General'});
        page.add(group);

        const addSpin = (key, title, subtitle, max) => {
            const row = new Adw.SpinRow({
                title,
                subtitle,
                adjustment: new Gtk.Adjustment({lower: 0, upper: max, step_increment: 1}),
            });
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        };

        addSpin('top-margin', 'Top margin', 'Pixels from the top of the screen', 64);
        addSpin('task-threshold-sec', 'Task alert threshold', 'Seconds a command must run before it is tracked', 3600);
        addSpin('otp-clipboard-clear-sec', 'Clear OTP from clipboard', 'Seconds; 0 keeps it', 600);

        window.add(page);
    }
}
