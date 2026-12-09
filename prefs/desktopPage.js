import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

// Same order and ids as the 'tweak-animation-speed' choices in the schema.
const SPEEDS = [
    ['default', 'Default'],
    ['fast', 'Fast'],
    ['faster', 'Faster'],
    ['fastest', 'Fastest'],
];

// Shell tweaks that replace what Just Perfection did for this desktop. All are off by
// default, so turning the extension on never changes GNOME behind the user's back.
export function buildDesktopPage(settings) {
    const page = new Adw.PreferencesPage({title: 'Desktop', icon_name: 'video-display-symbolic'});

    const group = (title, description = null) => {
        const g = new Adw.PreferencesGroup({title, description});
        page.add(g);
        return g;
    };
    const addSwitch = (target, key, title, subtitle = null) => {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        target.add(row);
    };

    const bar = group('Top bar', 'Turn Just Perfection off first, so the two do not fight over the same things.');
    addSwitch(bar, 'tweak-hide-clock', 'Hide the clock', 'The island shows the time, date and calendar');
    addSwitch(bar, 'tweak-tray-in-island', 'Tray icons in the island', 'Only Wi-Fi, sound and battery stay on the right');
    addSwitch(bar, 'tweak-clock-right', 'Clock on the right', 'Frees the centre for the island');
    addSwitch(bar, 'tweak-hide-keyboard-indicator', 'Hide keyboard layout indicator');
    addSwitch(bar, 'tweak-island-quick-settings', 'Island-style Quick Settings', 'Black panel and white toggles for the menu on the right');
    addSwitch(bar, 'tweak-hide-notification-dot', 'Hide notification dot', 'The dot or bell next to the clock');

    const calendar = group('Calendar menu');
    addSwitch(calendar, 'tweak-hide-calendar-events', 'Hide events');
    addSwitch(calendar, 'tweak-hide-world-clocks', 'Hide world clocks');
    addSwitch(calendar, 'tweak-hide-calendar-weather', 'Hide weather');

    const desktop = group('Desktop and overview');
    addSwitch(desktop, 'tweak-start-on-desktop', 'Start on the desktop', 'Instead of the overview; takes effect at the next login');
    addSwitch(desktop, 'tweak-no-workspace-popup', 'No workspace switcher pop-up');
    addSwitch(desktop, 'tweak-no-desktop-menu', 'No desktop right-click menu');
    addSwitch(desktop, 'tweak-super-overview-only', 'Super opens the overview only', 'A second press does not jump to the app grid');
    addSwitch(desktop, 'tweak-hide-overview-search', 'Hide overview search box', 'Typing in the overview still searches');
    addSwitch(desktop, 'tweak-focus-attention', 'Focus windows that need attention', 'Instead of only showing "… is ready"');

    const speed = new Adw.ComboRow({
        title: 'Animation speed',
        subtitle: 'All GNOME animations, including the island',
        model: Gtk.StringList.new(SPEEDS.map(([, label]) => label)),
    });
    const syncSpeed = () => {
        speed.selected = Math.max(0, SPEEDS.findIndex(([id]) => id === settings.get_string('tweak-animation-speed')));
    };
    syncSpeed();
    const id = settings.connect('changed::tweak-animation-speed', syncSpeed);
    speed.connect('destroy', () => settings.disconnect(id));
    speed.connect('notify::selected', () => {
        const value = SPEEDS[speed.selected]?.[0];
        if (value && value !== settings.get_string('tweak-animation-speed'))
            settings.set_string('tweak-animation-speed', value);
    });
    desktop.add(speed);

    return page;
}
