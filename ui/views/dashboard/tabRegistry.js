// The dashboard's tabs, in strip order. A later feature adds one entry here and one factory in
// tabFactories.js (or calls registerTab() before the dashboard is built).
// {id, title, icon, iconFill, optional}: `icon` and `iconFill` are icons/ names ("di-" prefix)
// or theme icon names; `iconFill` is shown while the tab is open (may equal `icon`).
// `optional` tabs start hidden until setTabEnabled(id, true). `instant` tabs are switched to and
// from without the slide (their content is read by on-screen position, e.g. the shelf's drop overlay).
export const TAB_REGISTRY = [
    {id: 'calendar', title: 'Calendar', icon: 'di-calendar', iconFill: 'di-calendar-fill'},
    {id: 'system', title: 'System', icon: 'di-gauge', iconFill: 'di-gauge-fill'},
    {id: 'notifications', title: 'Notifications', icon: 'di-bell', iconFill: 'di-bell-fill'},
    {id: 'timer', title: 'Timer', icon: 'di-timer', iconFill: 'di-timer-fill'},
    {id: 'shelf', title: 'Shelf', icon: 'di-shelf', iconFill: 'di-shelf-fill', optional: true, instant: true},
    {id: 'ai', title: 'AI', icon: 'di-sparkle-symbolic', iconFill: 'di-sparkle-symbolic', optional: true},
    {id: 'clipboard', title: 'Clipboard', icon: 'di-clipboard', iconFill: 'di-clipboard', optional: true},
    {id: 'notes', title: 'Notes', icon: 'di-text', iconFill: 'di-text', optional: true},
    {id: 'call', title: 'Call', icon: 'di-phone', iconFill: 'di-phone-fill', optional: true},
    {id: 'reminders', title: 'Reminders', icon: 'di-tasks', iconFill: 'di-tasks-fill', optional: true},
];

// Adds (or replaces, by id) an entry; `before` is an optional id to insert ahead of.
export function registerTab(entry, before = null) {
    const at = TAB_REGISTRY.findIndex(e => e.id === entry.id);
    if (at >= 0)
        TAB_REGISTRY.splice(at, 1);
    const to = before ? TAB_REGISTRY.findIndex(e => e.id === before) : -1;
    TAB_REGISTRY.splice(to >= 0 ? to : TAB_REGISTRY.length, 0, entry);
}
