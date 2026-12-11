import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {buildDesktopPage} from './prefs/desktopPage.js';
import {buildExtrasPage} from './prefs/extrasPage.js';

const ISLAND_STYLES = [
    ['notch', 'macOS Notch'],
    ['pill', 'Floating Pill'],
];

const MONITOR_MODES = [
    ['primary', 'Primary monitor'],
    ['active', 'Active monitor'],
    ['all', 'All monitors'],
];

const ANIMATION_STYLES = [
    ['spring', 'Spring (fluid, interruptible)'],
    ['macos', 'macOS Spring'],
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
        const appearance = new Adw.PreferencesGroup({title: 'Appearance'});
        const behaviour = new Adw.PreferencesGroup({title: 'Features and Behavior'});
        const alerts = new Adw.PreferencesGroup({title: 'System Alerts'});
        page.add(appearance);
        page.add(behaviour);
        page.add(alerts);

        const addCombo = (target, key, title, subtitle, choices) => {
            const row = new Adw.ComboRow({
                title,
                subtitle,
                model: Gtk.StringList.new(choices.map(([, label]) => label)),
            });
            const sync = () => {
                const i = choices.findIndex(([id]) => id === settings.get_string(key));
                row.selected = Math.max(0, i);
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

        const addSwitch = (target, key, title, subtitle) => {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            target.add(row);
            return row;
        };

        // Appearance
        addCombo(appearance, 'island-style', 'Island style', 'Docked notch with curved ears or floating pill', ISLAND_STYLES);
        addCombo(appearance, 'monitor-mode', 'Monitor placement', 'Which monitor shows the island', MONITOR_MODES);
        addCombo(appearance, 'animation-style', 'Animation style', 'Motion curve and timing', ANIMATION_STYLES);
        addSpin(appearance, 'top-margin', 'Pill top margin', 'Pixels from the top edge in Floating Pill mode', 64);
        addSpin(appearance, 'dashboard-width', 'Dashboard width', 'Size of the opened island in pixels', 900, 440);
        addSpin(appearance, 'dashboard-height', 'Dashboard height', 'Size of the opened island in pixels', 600, 260);
        addSwitch(appearance, 'tweak-macos-topbar', 'macOS transparent top bar',
            'Transparent over the desktop, solid black (fused with the notch) when a window is maximized');

        // Features & Behavior
        addSwitch(behaviour, 'expand-on-hover', 'Expand on hover', 'Show details while the pointer is over the island');
        addSwitch(behaviour, 'auto-hide-idle', 'Hide when idle', 'Fade out when idle; reveal on top-edge hover');
        addSwitch(behaviour, 'notification-peek', 'Notification banner peek', 'Briefly expand incoming notifications inside the island');
        addSwitch(behaviour, 'enable-file-shelf', 'File drop shelf', 'Drag and drop temporary file holding tray in the island');
        addSwitch(behaviour, 'scroll-volume', 'Scroll wheel volume', 'Adjust volume by scrolling on the collapsed island or media card');
        addSpin(behaviour, 'task-threshold-sec', 'Task alert threshold', 'Seconds a command must run before it is tracked', 3600, 1);
        addSpin(behaviour, 'otp-clipboard-clear-sec', 'Clear OTP from clipboard', 'Seconds; 0 keeps it', 600);

        // System Alerts
        addSwitch(alerts, 'alert-bluetooth', 'Bluetooth devices', 'AirPods-style popup when devices connect or disconnect');
        addSwitch(alerts, 'alert-lock-keys', 'Caps Lock and Num Lock', 'When either is turned on or off');
        addSwitch(alerts, 'alert-dnd', 'Do Not Disturb', 'When it is turned on or off');
        addSwitch(alerts, 'alert-power', 'Battery and charger', 'Charger plugged or unplugged, fully charged, battery at 20% and 10%');
        addSwitch(alerts, 'alert-removable', 'USB drives and SD cards', 'When one is connected or removed');

        window.add(page);
        window.add(buildExtrasPage(settings));
        window.add(buildDesktopPage(settings));
    }
}
