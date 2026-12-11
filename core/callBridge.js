import {CallProvider} from '../providers/call.js';
import {pushAlert, removeAlertFrom} from './alerts.js';

const SOURCE = 'call';

// Glue between the call provider and the dashboard's Call tab (kept out of extras.js): owns the provider
// while 'enable-call-tab' is on, pushes call state into the tab, and flashes a short alert when a call
// begins. The tab itself is only listed while a call is active.
//
// host: {settings, queue, getDashboard(), closeIsland()}
export class CallBridge {
    constructor(host) {
        this._host = host;
        this._provider = null;
        this._wasActive = false;
        this._settingsId = host.settings.connect('changed::enable-call-tab', () => this._sync());
        this._sync();
    }

    get _view() {
        return this._host?.getDashboard() ?? null;
    }

    _sync() {
        if (!this._host)
            return;
        const on = this._host.settings.get_boolean('enable-call-tab');
        if (on && !this._provider) {
            this._provider = new CallProvider(state => this._onState(state));
            this._view?.setCallHandlers({
                toggleMute: () => this._provider?.toggleMuted(),
                raise: () => {
                    this._provider?.raise();
                    this._host?.closeIsland();
                },
            });
        } else if (!on && this._provider) {
            this._provider.destroy();
            this._provider = null;
            this._onState({active: false});
        }
    }

    _onState(state) {
        this._view?.setCallState(state);
        if (state.active && !this._wasActive) {
            pushAlert(this._host.queue, SOURCE, {
                icon: state.appIcon ?? 'call-start-symbolic',
                title: 'On a call',
                detail: state.appName,
                tone: 'good',
            });
        } else if (!state.active && this._wasActive) {
            removeAlertFrom(this._host.queue, SOURCE);
        }
        this._wasActive = state.active;
    }

    destroy() {
        this._host.settings.disconnect(this._settingsId);
        this._provider?.destroy();
        this._provider = null;
        removeAlertFrom(this._host.queue, SOURCE);
        this._host = null;
    }
}
