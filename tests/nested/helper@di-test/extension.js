import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
// Scratch-only: lets the test script use org.gnome.Shell.Eval inside the nested session.
export default class H extends Extension {
    enable() { global.context.unsafe_mode = true; }
    disable() { global.context.unsafe_mode = false; }
}
