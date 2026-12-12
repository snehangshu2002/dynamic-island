import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Drops the binding for `key` if `bound`, then binds it again to `callback` when `enabled`.
// Returns whether the key is bound now. POPUP is included so the shortcut also works while the
// island holds its grab.
export function rebindKey(bound, key, settings, enabled, callback) {
    if (bound)
        Main.wm.removeKeybinding(key);
    if (!enabled)
        return false;
    const action = Main.wm.addKeybinding(key, settings, Meta.KeyBindingFlags.NONE,
        Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP, callback);
    return action !== Meta.KeyBindingAction.NONE;
}
