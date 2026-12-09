import Gio from 'gi://Gio';

import {pushAlert, removeAlertFrom} from '../core/alerts.js';

const SOURCE = 'removable';

// Only drives the user plugs in (USB sticks, SD cards), not network shares or internal
// partitions mounted later.
export function isRemovableMount(mount) {
    if (!mount || mount.is_shadowed())
        return false;
    const drive = mount.get_drive();
    if (!drive)
        return false;
    return drive.is_removable() || drive.is_media_removable() || mount.can_eject();
}

// USB drive / SD card mounted or removed, from the same Gio.VolumeMonitor signals GNOME
// Shell 46's ui/components/autorunManager.js uses. No UI here.
export class RemovableProvider {
    constructor(queue, settings) {
        this._queue = queue;
        this._settings = settings;
        this._monitor = Gio.VolumeMonitor.get();
        this._ids = [
            this._monitor.connect('mount-added', (_m, mount) => this._onMount(mount, true)),
            this._monitor.connect('mount-removed', (_m, mount) => this._onMount(mount, false)),
        ];
    }

    _onMount(mount, added) {
        if (!this._settings.get_boolean('alert-removable') || !isRemovableMount(mount))
            return;
        pushAlert(this._queue, SOURCE, {
            icon: mount.get_symbolic_icon() ?? 'drive-removable-media-symbolic',
            title: mount.get_name(),
            detail: added ? 'Connected' : 'Removed',
            tone: added ? 'good' : 'normal',
        });
    }

    destroy() {
        this._ids?.forEach(id => this._monitor.disconnect(id));
        this._ids = null;
        this._monitor = null;
        removeAlertFrom(this._queue, SOURCE);
        this._queue = null;
        this._settings = null;
    }
}
