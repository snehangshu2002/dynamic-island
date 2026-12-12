import {DataFile} from '../core/dataFile.js';

// Scratchpad text kept in $XDG_DATA_HOME/dynamic-island/scratchpad.txt. A pending save is flushed
// on destroy so nothing typed right before disable (e.g. screen lock) is lost.
export class NotesProvider {
    constructor({onLoaded}) {
        this._text = '';
        this._file = new DataFile('scratchpad.txt', {
            delayMs: 500,
            label: 'the scratchpad',
            serialize: () => this._text,
        });
        this._file.load(text => {
            // Typing that happened before the load finished wins over the file.
            if (!this._file.dirty)
                this._text = text ?? '';
            onLoaded(this._text);
        });
    }

    setText(text) {
        if (text === this._text)
            return;
        this._text = text;
        this._file.touch();
    }

    destroy() {
        this._file.destroy();
    }
}
