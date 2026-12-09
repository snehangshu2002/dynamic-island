import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildDesktopPage} from './prefs/desktopPage.js';

// Same order and keys as the 'animation-style' choices in the schema.
const ANIMATION_STYLES = [
    ['fluid', 'Fluid'],
    ['smooth', 'Smooth'],
    ['default', 'Default'],
    ['bouncy', 'Bouncy'],
    ['snappy', 'Snappy'],
];

export default class DynamicIslandPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'Island', icon_name: 'preferences-system-symbolic'});
        const group = new Adw.PreferencesGroup({title: 'General'});
        const look = new Adw.PreferencesGroup({title: 'Behaviour'});
        const alerts = new Adw.PreferencesGroup({title: 'System alerts'});
        page.add(group);
        page.add(look);
        page.add(alerts);

        const addSpin = (key, title, subtitle, max) => {
            const row = new Adw.SpinRow({
                title,
                subtitle,
                adjustment: new Gtk.Adjustment({lower: 0, upper: max, step_increment: 1}),
            });
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        };

        const addSwitch = (key, title, subtitle, target = look) => {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            target.add(row);
        };

        addSpin('top-margin', 'Top margin', 'Pixels from the top of the screen', 64);
        addSpin('task-threshold-sec', 'Task alert threshold', 'Seconds a command must run before it is tracked', 3600);
        addSpin('otp-clipboard-clear-sec', 'Clear OTP from clipboard', 'Seconds; 0 keeps it', 600);

        const style = new Adw.ComboRow({
            title: 'Animation style',
            model: Gtk.StringList.new(ANIMATION_STYLES.map(([, label]) => label)),
        });
        const syncStyle = () => {
            const i = ANIMATION_STYLES.findIndex(([id]) => id === settings.get_string('animation-style'));
            style.selected = Math.max(0, i);
        };
        syncStyle();
        settings.connect('changed::animation-style', syncStyle);
        style.connect('notify::selected', () => {
            const id = ANIMATION_STYLES[style.selected]?.[0];
            if (id && id !== settings.get_string('animation-style'))
                settings.set_string('animation-style', id);
        });
        look.add(style);

        addSwitch('expand-on-hover', 'Expand on hover', 'Show details while the pointer is over the island');
        addSwitch('auto-hide-idle', 'Hide when idle', 'Fade the island out when there is nothing to show');

        addSwitch('alert-lock-keys', 'Caps Lock and Num Lock', 'When either is turned on or off', alerts);
        addSwitch('alert-dnd', 'Do Not Disturb', 'When it is turned on or off', alerts);
        addSwitch('alert-power', 'Battery and charger', 'Charger plugged or unplugged, fully charged, battery at 20% and 10%', alerts);
        addSwitch('alert-removable', 'USB drives and SD cards', 'When one is connected or removed', alerts);

        window.add(page);
        window.add(buildDesktopPage(settings));
    }
}
