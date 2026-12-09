import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// URI helpers shared by the Shelf view, its D-Bus service and the clipboard code.
// No UI and no I/O here.

export const MAX_URI_LEN = 4096;

export function normalizeUri(raw) {
    if (typeof raw !== 'string')
        return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.length > MAX_URI_LEN)
        return null;
    if (trimmed.startsWith('/'))
        return Gio.File.new_for_path(trimmed).get_uri();
    if (trimmed.startsWith('~/'))
        return Gio.File.new_for_path(GLib.build_filenamev([GLib.get_home_dir(), trimmed.slice(2)])).get_uri();
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed))
        return null;
    // Canonical escaping, so 'a b' and 'a%20b' dedupe to one shelf item.
    if (/^file:\/\//i.test(trimmed)) {
        try { return Gio.File.new_for_uri(trimmed).get_uri(); } catch { return null; }
    }
    return trimmed;
}

export function splitUriLines(text) {
    return typeof text === 'string' ? text.split(/\r?\n/).map(normalizeUri).filter(Boolean) : [];
}

/** Extracts normalized URIs from GNOME Shell / GTK / plain DND payloads. */
export function extractUris(source, depth = 0) {
    if (!source || depth > 2)
        return [];
    if (typeof source === 'string')
        return splitUriLines(source);
    if (Array.isArray(source))
        return source.flatMap(s => extractUris(s, depth + 1));
    if (typeof source.get_uris === 'function') {
        try { return extractUris(source.get_uris(), depth + 1); } catch { return []; }
    }
    if (source.uris !== undefined)
        return extractUris(source.uris, depth + 1);
    if (typeof source.uri === 'string')
        return extractUris(source.uri, depth + 1);
    if (typeof source.file?.get_uri === 'function')
        return extractUris(source.file.get_uri(), depth + 1);
    if (typeof source.get_text === 'function') {
        try { return splitUriLines(source.get_text()); } catch { return []; }
    }
    if (typeof source.get_data === 'function') {
        try {
            const data = source.get_data();
            return splitUriLines(typeof data === 'string' ? data : new TextDecoder().decode(data));
        } catch { return []; }
    }
    return source._dragActor ? extractUris(source._dragActor, depth + 1) : [];
}

// file:// URIs are the only ones a file manager or GSConnect can act on.
export function isFileUri(uri) {
    return typeof uri === 'string' && uri.startsWith('file://');
}

export function uriToPath(uri) {
    try {
        return Gio.File.new_for_uri(uri).get_path();
    } catch {
        return null;
    }
}
