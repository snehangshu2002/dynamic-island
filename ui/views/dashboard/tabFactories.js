import {CalendarTab} from './calendarTab.js';
import {SystemTab} from './systemTab.js';
import {NotificationsTab} from './notificationsTab.js';
import {TimerTab} from './timerTab.js';
import {ShelfView} from '../shelfView.js';
import {AiTab} from './aiTab.js';
import {ClipboardTab} from './clipboardTab.js';
import {NotesTab} from './notesTab.js';
import {RemindersTab} from './remindersTab.js';
import {CallTab} from './callTab.js';

// id -> (actions, view) => tab. A tab exposes `actor` and optionally `focus()`; it may call
// view.setBadge(id, count) for a count on its icon. Registry entries without a factory here are
// skipped, so a half-added tab can't break the dashboard.
export const TAB_FACTORIES = {
    calendar: () => new CalendarTab(),
    system: () => new SystemTab(),
    notifications: actions => new NotificationsTab(actions),
    timer: actions => new TimerTab(actions),
    shelf: (_actions, view) => new ShelfView({onCountChanged: c => view.setBadge('shelf', c)}),
    ai: actions => new AiTab(actions),
    clipboard: actions => new ClipboardTab(actions),
    notes: actions => new NotesTab(actions),
    reminders: actions => new RemindersTab(actions),
    call: () => new CallTab(),
};
