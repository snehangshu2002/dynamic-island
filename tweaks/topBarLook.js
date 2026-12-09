import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {TweakSet} from './tweakSet.js';
import {WallpaperTone} from './wallpaperTone.js';

const PANEL_CLASSES = ['di-topbar-panel', 'di-topbar-transparent', 'di-topbar-glass', 'di-topbar-light'];

// Dynamic transparent/solid top bar with macOS-style right-side status icons.
// Transparent over the desktop; solid black (the notch's own colour, so the two fuse) when
// Overview is open or a window on the active workspace & primary monitor is maximized.
// Over a light wallpaper the transparent bar switches to dark icons (di-topbar-light).
// Leaves Activities untouched. onSolidChanged(solid) reports the bar state to the island.
function topBarLookTweak(onSolidChanged) {
    let active = false;
    let solid = false;
    const report = next => {
        if (next === solid)
            return;
        solid = next;
        onSolidChanged?.(solid);
    };
    let overviewOpen = false;
    let watchedWs = null;
    let wsAddedId = 0;
    let wsRemovedId = 0;
    let wsChangedId = 0;
    let displayIds = [];
    let overviewIds = [];
    let tone = null;
    const winSignals = new Map(); // Meta.Window -> number[]

    const unwatchWindow = win => {
        const ids = winSignals.get(win);
        if (!ids)
            return;
        winSignals.delete(win);
        for (const id of ids) {
            try {
                win.disconnect(id);
            } catch {
                // Window may already be finalized after 'unmanaged'.
            }
        }
    };

    const unwatchAllWindows = () => {
        for (const [win, ids] of winSignals) {
            for (const id of ids) {
                try {
                    win.disconnect(id);
                } catch {
                    // Ignore finalized windows during teardown.
                }
            }
        }
        winSignals.clear();
    };

    const hasMaximizedWindow = () => {
        const ws = global.workspace_manager.get_active_workspace();
        if (!ws)
            return false;
        const primaryIndex = Main.layoutManager.primaryMonitor?.index ??
            Main.layoutManager.primaryIndex ?? -1;
        return ws.list_windows().some(win => {
            if (win.minimized || win.is_hidden?.())
                return false;
            if (win.window_type === Meta.WindowType.DESKTOP ||
                win.window_type === Meta.WindowType.DOCK)
                return false;
            if (primaryIndex >= 0 && win.get_monitor() !== primaryIndex)
                return false;
            return Boolean(win.maximized_horizontally && win.maximized_vertically);
        });
    };

    const applyRightClean = enable => {
        const targets = [
            Main.panel._rightBox,
            Main.panel.statusArea.quickSettings?.container,
        ];
        for (const actor of targets) {
            if (!actor)
                continue;
            try {
                if (enable)
                    actor.add_style_class_name('di-topbar-right-clean');
                else
                    actor.remove_style_class_name('di-topbar-right-clean');
            } catch {
                // Actor may already be disposed on shell shutdown.
            }
        }
    };

    const sync = () => {
        if (!active)
            return;
        applyRightClean(true);
        const glass = overviewOpen || hasMaximizedWindow();
        if (glass) {
            Main.panel.add_style_class_name('di-topbar-glass');
            Main.panel.remove_style_class_name('di-topbar-transparent');
        } else {
            Main.panel.add_style_class_name('di-topbar-transparent');
            Main.panel.remove_style_class_name('di-topbar-glass');
        }
        // Dark icons only where the wallpaper shows through; the black bar keeps white ones.
        if (!glass && tone?.light)
            Main.panel.add_style_class_name('di-topbar-light');
        else
            Main.panel.remove_style_class_name('di-topbar-light');
        report(glass);
    };

    const watchWindow = win => {
        if (!win || winSignals.has(win))
            return;
        const ids = [
            win.connect('notify::maximized-horizontally', sync),
            win.connect('notify::maximized-vertically', sync),
            win.connect('notify::minimized', sync),
            win.connect('unmanaged', () => {
                unwatchWindow(win);
                sync();
            }),
        ];
        winSignals.set(win, ids);
    };

    const unwatchWorkspace = () => {
        if (watchedWs) {
            if (wsAddedId)
                watchedWs.disconnect(wsAddedId);
            if (wsRemovedId)
                watchedWs.disconnect(wsRemovedId);
        }
        watchedWs = null;
        wsAddedId = 0;
        wsRemovedId = 0;
        unwatchAllWindows();
    };

    const watchActiveWorkspace = () => {
        unwatchWorkspace();
        const ws = global.workspace_manager.get_active_workspace();
        if (!ws)
            return;
        watchedWs = ws;
        wsAddedId = ws.connect('window-added', (_ws, win) => {
            watchWindow(win);
            sync();
        });
        wsRemovedId = ws.connect('window-removed', (_ws, win) => {
            unwatchWindow(win);
            sync();
        });
        for (const win of ws.list_windows())
            watchWindow(win);
    };

    return {
        apply() {
            active = true;
            overviewOpen = Boolean(Main.overview.visible);
            Main.panel.add_style_class_name('di-topbar-panel');
            applyRightClean(true);

            wsChangedId = global.workspace_manager.connect('active-workspace-changed', () => {
                watchActiveWorkspace();
                sync();
            });
            displayIds = [
                global.display.connect('notify::focus-window', sync),
                global.display.connect('window-entered-monitor', (_d, _m, win) => {
                    if (watchedWs && win?.located_on_workspace?.(watchedWs))
                        watchWindow(win);
                    sync();
                }),
                global.display.connect('window-left-monitor', sync),
            ];
            overviewIds = [
                Main.overview.connect('showing', () => {
                    overviewOpen = true;
                    sync();
                }),
                Main.overview.connect('hiding', () => {
                    overviewOpen = false;
                    sync();
                }),
            ];
            tone = new WallpaperTone(sync);
            watchActiveWorkspace();
            sync();
        },
        reset() {
            active = false;
            overviewOpen = false;
            if (wsChangedId) {
                global.workspace_manager.disconnect(wsChangedId);
                wsChangedId = 0;
            }
            for (const id of displayIds)
                global.display.disconnect(id);
            displayIds = [];
            for (const id of overviewIds)
                Main.overview.disconnect(id);
            overviewIds = [];
            unwatchWorkspace();
            tone?.destroy();
            tone = null;

            for (const cls of PANEL_CLASSES)
                Main.panel.remove_style_class_name(cls);
            applyRightClean(false);
            report(false);
        },
    };
}

export class TopBarLookTweaks {
    constructor(settings, onSolidChanged = null) {
        if (settings?.settings_schema && !settings.settings_schema.has_key('tweak-macos-topbar')) {
            this._set = null;
            return;
        }
        this._set = new TweakSet(settings, {
            'tweak-macos-topbar': topBarLookTweak(onSolidChanged),
        });
    }

    get active() {
        return this._set ? this._set.active : [];
    }

    destroy() {
        this._set?.destroy();
        this._set = null;
    }
}
