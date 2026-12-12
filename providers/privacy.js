import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const isVisible = actor => actor?.visible === true;

// Observes GNOME Shell's own privacy indicators (microphone, camera, screen recording /
// sharing) via Main.panel.statusArea and emits plain `{mic, camera, screen}` state
// whenever any boolean changes.
export class PrivacyProvider {
    constructor(onChange) {
        this._onChange = onChange;
        this._state = null;
        this._watched = new Map(); // actor -> {visId, destroyId}
        this._rightBox = null;
        this._rightBoxId = 0;
        this._qsIndicators = null;
        this._qsIndicatorsId = 0;
        this._idleId = 0;

        this._bindContainers();
        this._bindIndicators();
        this._sync();

        // QuickSettings._setupIndicators() is async in GNOME 46, so re-scan on idle in
        // case _camera, _volumeInput or _remoteAccess attach right after enable().
        this._scheduleRescan();
    }

    _scheduleRescan() {
        if (this._idleId)
            return;
        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._idleId = 0;
            this._bindContainers();
            this._bindIndicators();
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    _bindContainers() {
        try {
            const rightBox = Main.panel?._rightBox;
            if (rightBox && rightBox !== this._rightBox) {
                if (this._rightBox && this._rightBoxId)
                    this._rightBox.disconnect(this._rightBoxId);
                this._rightBox = rightBox;
                this._rightBoxId = rightBox.connect('child-added', () => this._scheduleRescan());
            }
        } catch {
            // Ignore missing/non-standard panel structure.
        }

        try {
            const indicators = Main.panel?.statusArea?.quickSettings?._indicators;
            if (indicators && indicators !== this._qsIndicators) {
                if (this._qsIndicators && this._qsIndicatorsId)
                    this._qsIndicators.disconnect(this._qsIndicatorsId);
                this._qsIndicators = indicators;
                this._qsIndicatorsId = indicators.connect('child-added', () => this._scheduleRescan());
            }
        } catch {
            // Ignore missing quickSettings._indicators.
        }
    }

    _watch(target) {
        if (!target || this._watched.has(target))
            return;
        const visId = target.connect('notify::visible', () => this._sync());
        const destroyId = target.connect('destroy', () => {
            this._watched.delete(target);
            this._sync();
        });
        this._watched.set(target, {visId, destroyId});
    }

    _bindIndicators() {
        try {
            const sa = Main.panel?.statusArea;
            const qs = sa?.quickSettings;
            const targets = [
                sa?.screenRecording,
                sa?.screenRecording?.container,
                sa?.screenSharing,
                sa?.screenSharing?.container,
                qs?._remoteAccess,
                qs?._remoteAccess?._indicator,
                qs?._volumeInput,
                qs?._volumeInput?._indicator,
                qs?._volume?._input,
                qs?._volume?._input?._indicator,
                qs?._camera,
                qs?._camera?._indicator,
            ];
            for (const target of targets)
                this._watch(target);
        } catch {
            // Guard against unexpected private property access errors.
        }
    }

    _readState() {
        let mic = false;
        let camera = false;
        let screen = false;
        try {
            const sa = Main.panel?.statusArea;
            const qs = sa?.quickSettings;

            const volumeInput = qs?._volumeInput ?? qs?._volume?._input;
            mic = isVisible(volumeInput) || isVisible(volumeInput?._indicator);

            camera = isVisible(qs?._camera) || isVisible(qs?._camera?._indicator);

            const rec = sa?.screenRecording;
            const share = sa?.screenSharing;
            screen =
                (isVisible(rec) && rec?.container?.visible !== false) ||
                (isVisible(share) && share?.container?.visible !== false) ||
                isVisible(qs?._remoteAccess) ||
                isVisible(qs?._remoteAccess?._indicator);
        } catch {
            // Leave defaults on error.
        }
        return {mic, camera, screen};
    }

    _sync() {
        const next = this._readState();
        if (this._state &&
            this._state.mic === next.mic &&
            this._state.camera === next.camera &&
            this._state.screen === next.screen)
            return;
        this._state = next;
        this._onChange({...next});
    }

    destroy() {
        if (this._idleId) {
            GLib.source_remove(this._idleId);
            this._idleId = 0;
        }
        if (this._rightBox && this._rightBoxId)
            this._rightBox.disconnect(this._rightBoxId);
        this._rightBox = null;
        this._rightBoxId = 0;

        if (this._qsIndicators && this._qsIndicatorsId)
            this._qsIndicators.disconnect(this._qsIndicatorsId);
        this._qsIndicators = null;
        this._qsIndicatorsId = 0;

        for (const [target, {visId, destroyId}] of this._watched) {
            target.disconnect(visId);
            target.disconnect(destroyId);
        }
        this._watched.clear();
    }
}
