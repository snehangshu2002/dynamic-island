#!/usr/bin/env -S gjs -m
// AI chat popup for the Dynamic Island: Gemini or ChatGPT's own web app in a small frameless
// window under the island. No API key: you sign in once on the site, and the login is kept
// in a persistent WebKit session under $XDG_CACHE_HOME/dynamic-island/ai-web/.
//
//   ai-popup.js [--service gemini|chatgpt]
//   ai-popup.js --version     print the version and exit (used for syntax checks)
//
// Without WebKitGTK 6.0 it opens the site in the default browser instead and exits.
// It quits with Escape, the ✕ button, or when the extension goes away, so it can't outlive
// disable(). The Shell places it under the island (a Wayland client can't position itself).

import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

const VERSION = '1';
const APP_ID = 'io.github.snehangshu2002.DynamicIsland.AiPopup';
const BUS_NAME = 'io.github.snehangshu2002.DynamicIsland';
const SERVICES = {
    gemini: {title: 'Gemini', url: 'https://gemini.google.com/app'},
    chatgpt: {title: 'ChatGPT', url: 'https://chatgpt.com'},
};

const args = System.programArgs ?? ARGV;
if (args.includes('--version')) {
    print(`ai-popup ${VERSION}`);
    System.exit(0);
}
const svcArg = args[args.indexOf('--service') + 1];
const START = SERVICES[svcArg] ? svcArg : 'gemini';

let WebKit = null;
try {
    WebKit = (await import('gi://WebKit?version=6.0')).default;
} catch {
    WebKit = null;
}

if (!WebKit) {
    // Graceful fallback: same site, in the user's browser.
    try {
        Gio.AppInfo.launch_default_for_uri(SERVICES[START].url, null);
    } catch (e) {
        printerr(`ai-popup: could not open the browser: ${e.message}`);
    }
    System.exit(0);
}

const CSS = `
window.di-ai-popup { background: transparent; }
.di-ai-card {
    background-color: #0b0b0c;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 22px;
}
.di-ai-bar { padding: 8px 10px; }
.di-ai-tab {
    min-height: 24px;
    padding: 0 14px;
    border-radius: 12px;
    background: transparent;
    color: rgba(255, 255, 255, 0.7);
    font-size: 12px;
    font-weight: 600;
}
.di-ai-tab:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
.di-ai-tab:checked { background: #fff; color: #000; }
.di-ai-close {
    min-width: 24px; min-height: 24px; padding: 0;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
}
.di-ai-web { border-radius: 0 0 21px 21px; }
`;

const AiPopup = GObject.registerClass(
class AiPopup extends Gtk.Application {
    _init() {
        super._init({application_id: APP_ID, flags: Gio.ApplicationFlags.NON_UNIQUE});
        this._watchId = 0;
        this._views = {};
    }

    vfunc_startup() {
        super.vfunc_startup();
        const provider = new Gtk.CssProvider();
        provider.load_from_string(CSS);
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
        // Quit when the extension (which owns this name) is disabled or the Shell restarts.
        this._watchId = Gio.bus_watch_name(Gio.BusType.SESSION, BUS_NAME,
            Gio.BusNameWatcherFlags.NONE, null, () => this.quit());
    }

    vfunc_shutdown() {
        if (this._watchId)
            Gio.bus_unwatch_name(this._watchId);
        this._watchId = 0;
        super.vfunc_shutdown();
    }

    _session() {
        const base = GLib.build_filenamev([GLib.get_user_cache_dir(), 'dynamic-island', 'ai-web']);
        return WebKit.NetworkSession.new(
            GLib.build_filenamev([base, 'data']),
            GLib.build_filenamev([base, 'cache']));
    }

    vfunc_activate() {
        const win = new Gtk.ApplicationWindow({
            application: this,
            title: 'Island AI',
            default_width: 460,
            default_height: 580,
            decorated: false,
            resizable: false,
            css_classes: ['di-ai-popup'],
        });

        const card = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, css_classes: ['di-ai-card'], overflow: Gtk.Overflow.HIDDEN});
        const bar = new Gtk.Box({spacing: 6, css_classes: ['di-ai-bar']});
        const stack = new Gtk.Stack({vexpand: true, hexpand: true, transition_type: Gtk.StackTransitionType.CROSSFADE});
        const session = this._session();

        let group = null;
        for (const [id, svc] of Object.entries(SERVICES)) {
            const tab = new Gtk.ToggleButton({label: svc.title, css_classes: ['di-ai-tab'], group});
            group ??= tab;
            tab.connect('toggled', () => {
                if (!tab.active)
                    return;
                // Each site loads the first time its tab is picked.
                if (!this._views[id]) {
                    const view = new WebKit.WebView({network_session: session, css_classes: ['di-ai-web']});
                    view.load_uri(svc.url);
                    stack.add_named(view, id);
                    this._views[id] = view;
                }
                stack.visible_child_name = id;
            });
            bar.append(tab);
            if (id === START)
                GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    tab.active = true;
                    return GLib.SOURCE_REMOVE;
                });
        }
        bar.append(new Gtk.Box({hexpand: true}));
        const close = new Gtk.Button({label: '✕', css_classes: ['di-ai-close'], tooltip_text: 'Close (Esc)'});
        close.connect('clicked', () => this.quit());
        bar.append(close);

        card.append(bar);
        card.append(stack);
        win.set_child(card);

        // Capture phase, so Escape closes the popup even while the web page has focus.
        const keys = new Gtk.EventControllerKey({propagation_phase: Gtk.PropagationPhase.CAPTURE});
        keys.connect('key-pressed', (_c, keyval) => {
            if (keyval === Gdk.KEY_Escape) {
                this.quit();
                return true;
            }
            return false;
        });
        win.add_controller(keys);
        win.present();
    }
});

const app = new AiPopup();
System.exit(await app.runAsync([System.programInvocationName]));
