import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

const SHAPES = [
    ['pixel', 'Pixel critter (walks)'],
    ['cloud', 'Cloud'],
    ['circle', 'Circle'],
    ['squircle', 'Squircle'],
    ['teardrop', 'Teardrop'],
    ['triangle', 'Triangle'],
    ['cube', 'Cube'],
    ['spark', 'Spark (animated)'],
];
const COLORS = [
    ['teal', 'Teal'],
    ['blue', 'Blue'],
    ['purple', 'Purple'],
    ['orange', 'Orange'],
    ['pink', 'Pink'],
    ['black', 'Black'],
    ['brown', 'Brown'],
    ['clay', 'Clay'],
];
const LAYOUTS = [
    ['with-date', 'Date and time'],
    ['with-stats', 'Time, CPU and RAM'],
    ['clean', 'Time only'],
];
const BACKENDS = [
    ['web', 'Web popout (sign in once, no key)'],
    ['cli', 'Local command (gemini or ollama)'],
    ['api', 'API key'],
];
const SERVICES = [
    ['gemini', 'Gemini'],
    ['chatgpt', 'ChatGPT'],
];
const UNITS = [
    ['celsius', 'Celsius'],
    ['fahrenheit', 'Fahrenheit'],
];

// Mascot, AI chat and the opt-in dashboard widgets.
export function buildExtrasPage(settings) {
    const page = new Adw.PreferencesPage({title: 'Extras', icon_name: 'applications-science-symbolic'});
    const group = (title, description = null) => {
        const g = new Adw.PreferencesGroup({title, description});
        page.add(g);
        return g;
    };
    const addSwitch = (target, key, title, subtitle = null) => {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        target.add(row);
        return row;
    };
    const addCombo = (target, key, title, subtitle, choices) => {
        const row = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new(choices.map(([, l]) => l))});
        const sync = () => {
            row.selected = Math.max(0, choices.findIndex(([id]) => id === settings.get_string(key)));
        };
        sync();
        const id = settings.connect(`changed::${key}`, sync);
        row.connect('destroy', () => settings.disconnect(id));
        row.connect('notify::selected', () => {
            const v = choices[row.selected]?.[0];
            if (v && v !== settings.get_string(key))
                settings.set_string(key, v);
        });
        target.add(row);
        return row;
    };
    const addEntry = (target, key, title, password = false) => {
        const row = password ? new Adw.PasswordEntryRow({title}) : new Adw.EntryRow({title});
        settings.bind(key, row, 'text', Gio.SettingsBindFlags.DEFAULT);
        target.add(row);
        return row;
    };

    const mascot = group('Mascot Bot', 'A small companion in the idle island. Its eyes follow the pointer; click it to open AI chat.');
    addSwitch(mascot, 'mascot-enabled', 'Show the mascot');
    addCombo(mascot, 'mascot-shape', 'Shape', null, SHAPES);
    addCombo(mascot, 'mascot-color', 'Colour', null, COLORS);
    addCombo(mascot, 'mascot-layout', 'Idle island layout', null, LAYOUTS);

    const ai = group('AI Chat', 'Gemini or ChatGPT without an API key. Super+I toggles it from anywhere.');
    addSwitch(ai, 'enable-ai-chat', 'AI chat', 'AI tab, mascot click and keyboard shortcut');
    addCombo(ai, 'ai-backend', 'Backend', null, BACKENDS);
    addCombo(ai, 'ai-web-service', 'Web popout opens', null, SERVICES);
    addEntry(ai, 'ai-ollama-model', 'Ollama model');
    const shortcut = new Adw.EntryRow({title: 'Shortcut (e.g. <Super>i)', use_markup: false, show_apply_button: true});
    const syncShortcut = () => (shortcut.text = settings.get_strv('ai-shortcut')[0] ?? '');
    syncShortcut();
    const sid = settings.connect('changed::ai-shortcut', syncShortcut);
    shortcut.connect('destroy', () => settings.disconnect(sid));
    shortcut.connect('apply', () => {
        const text = shortcut.text.trim();
        if (text === '' || Gtk.accelerator_parse(text)[0])
            settings.set_strv('ai-shortcut', text ? [text] : []);
        else
            syncShortcut();
    });
    ai.add(shortcut);

    const keys = group('AI API keys (optional)', 'Only for the API key backend. Stored in dconf as plain text; leave empty to never use them.');
    addEntry(keys, 'ai-gemini-api-key', 'Gemini API key', true);
    addEntry(keys, 'ai-gemini-model', 'Gemini model');
    addEntry(keys, 'ai-openai-api-key', 'OpenAI API key', true);
    addEntry(keys, 'ai-openai-model', 'OpenAI model');

    const widgets = group('Dashboard Widgets');
    addSwitch(widgets, 'enable-clipboard-history', 'Clipboard history', 'Last 15 copied texts, in memory only; phone codes are never kept');
    addSwitch(widgets, 'enable-notes', 'Scratchpad', 'Notes saved to ~/.local/share/dynamic-island/scratchpad.txt');
    addSwitch(widgets, 'enable-weather', 'Weather', 'Asks Open-Meteo (internet) every 30 minutes; off means no network use');
    addEntry(widgets, 'weather-location', 'Weather city');
    addCombo(widgets, 'weather-units', 'Temperature unit', null, UNITS);

    return page;
}
