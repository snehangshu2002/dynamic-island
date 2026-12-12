import Adw from 'gi://Adw';

import {makeRows} from './rows.js';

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

    const {group, addSwitch, addCombo} = makeRows(settings);

    const bar = group(page, 'Top bar', 'Turn Just Perfection off first, so the two do not fight over the same things.');
    addSwitch(bar, 'tweak-hide-clock', 'Hide the clock', 'The island shows the time, date and calendar');
    addSwitch(bar, 'tweak-tray-in-island', 'Tray icons in the island', 'Only Wi-Fi, sound and battery stay on the right');
    addSwitch(bar, 'tweak-clock-right', 'Clock on the right', 'Frees the centre for the island');
    addSwitch(bar, 'tweak-hide-keyboard-indicator', 'Hide keyboard layout indicator');
    addSwitch(bar, 'tweak-island-quick-settings', 'Island-style Quick Settings', 'Black panel and white toggles for the menu on the right');
    addSwitch(bar, 'tweak-hide-notification-dot', 'Hide notification dot', 'The dot or bell next to the clock');

    const calendar = group(page, 'Calendar menu');
    addSwitch(calendar, 'tweak-hide-calendar-events', 'Hide events');
    addSwitch(calendar, 'tweak-hide-world-clocks', 'Hide world clocks');
    addSwitch(calendar, 'tweak-hide-calendar-weather', 'Hide weather');

    const desktop = group(page, 'Desktop and overview');
    addSwitch(desktop, 'tweak-start-on-desktop', 'Start on the desktop', 'Instead of the overview; takes effect at the next login');
    addSwitch(desktop, 'tweak-no-workspace-popup', 'No workspace switcher pop-up');
    addSwitch(desktop, 'tweak-no-desktop-menu', 'No desktop right-click menu');
    addSwitch(desktop, 'tweak-super-overview-only', 'Super opens the overview only', 'A second press does not jump to the app grid');
    addSwitch(desktop, 'tweak-hide-overview-search', 'Hide overview search box', 'Typing in the overview still searches');
    addSwitch(desktop, 'tweak-focus-attention', 'Focus windows that need attention', 'Instead of only showing "… is ready"');

    addCombo(desktop, 'tweak-animation-speed', 'Animation speed', 'All GNOME animations, including the island', SPEEDS);

    return page;
}
