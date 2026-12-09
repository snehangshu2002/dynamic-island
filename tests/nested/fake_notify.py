#!/usr/bin/env python3
"""Post one notification as <app-id> by calling org.gtk.Notifications.AddNotification directly,
the D-Bus call GSConnect's service ends up making (via GApplication) for mirrored phone
notifications. Calling it directly avoids GIO picking a different notification backend.
Usage: fake_notify.py <app-id> <id> <title> <body> [priority]  (priority: e.g. "urgent")
Prints nothing about the content (it may contain a test code)."""
import sys
from gi.repository import Gio, GLib

app_id, nid, title, body = sys.argv[1:5]
bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
props = {"title": GLib.Variant("s", title), "body": GLib.Variant("s", body)}
if len(sys.argv) > 5:
    props["priority"] = GLib.Variant("s", sys.argv[5])
try:
    bus.call_sync("org.gtk.Notifications", "/org/gtk/Notifications", "org.gtk.Notifications",
                  "AddNotification", GLib.Variant("(ssa{sv})", (app_id, nid, props)),
                  None, Gio.DBusCallFlags.NONE, 3000, None)
except GLib.Error as e:
    # Error text never includes the notification body.
    print(f"AddNotification failed: {e.message}", file=sys.stderr)
    sys.exit(1)
