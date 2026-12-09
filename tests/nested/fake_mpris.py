#!/usr/bin/env python3
"""Minimal fake MPRIS player for nested-session tests.
Usage: fake_mpris.py <name-suffix> <title> [Playing|Paused]
Logs method calls to stdout so tests can assert the extension called them.
Optional: FAKE_ART_DIR=<dir> sends file://<dir>/track<N>.png as art when that file exists."""
import os
import sys
from gi.repository import Gio, GLib

suffix, title = sys.argv[1], sys.argv[2]
state = {"status": sys.argv[3] if len(sys.argv) > 3 else "Playing", "track": 1}

XML = """<node>
<interface name="org.mpris.MediaPlayer2">
  <property name="Identity" type="s" access="read"/>
</interface>
<interface name="org.mpris.MediaPlayer2.Player">
  <method name="PlayPause"/><method name="Next"/><method name="Previous"/>
  <property name="PlaybackStatus" type="s" access="read"/>
  <property name="Metadata" type="a{sv}" access="read"/>
  <property name="Position" type="x" access="read"/>
  <property name="CanPlay" type="b" access="read"/>
  <property name="CanPause" type="b" access="read"/>
  <property name="CanGoNext" type="b" access="read"/>
  <property name="CanGoPrevious" type="b" access="read"/>
</interface></node>"""
node = Gio.DBusNodeInfo.new_for_xml(XML)
PI = "org.mpris.MediaPlayer2.Player"

def metadata():
    meta = {
        "mpris:trackid": GLib.Variant("o", f"/fake/track{state['track']}"),
        "xesam:title": GLib.Variant("s", f"{title} {state['track']}"),
        "xesam:artist": GLib.Variant("as", ["Fake Artist"]),
        "mpris:length": GLib.Variant("x", 180_000_000),
    }
    art_dir = os.environ.get("FAKE_ART_DIR")
    if art_dir:
        art = os.path.join(art_dir, f"track{state['track']}.png")
        if os.path.exists(art):
            meta["mpris:artUrl"] = GLib.Variant("s", "file://" + art)
    return GLib.Variant("a{sv}", meta)

def get_prop(conn, sender, path, iface, prop):
    return {
        "Identity": lambda: GLib.Variant("s", f"Fake {suffix}"),
        "PlaybackStatus": lambda: GLib.Variant("s", state["status"]),
        "Metadata": metadata,
        "Position": lambda: GLib.Variant("x", 42_000_000),
    }.get(prop, lambda: GLib.Variant("b", True))()

def changed(conn, props):
    conn.emit_signal(None, "/org/mpris/MediaPlayer2", "org.freedesktop.DBus.Properties",
                     "PropertiesChanged", GLib.Variant("(sa{sv}as)", (PI, props, [])))

def method(conn, sender, path, iface, name, params, inv):
    print(f"CALL {name}", flush=True)
    if name == "PlayPause":
        state["status"] = "Paused" if state["status"] == "Playing" else "Playing"
        changed(conn, {"PlaybackStatus": GLib.Variant("s", state["status"])})
    elif name in ("Next", "Previous"):
        state["track"] += 1 if name == "Next" else -1
        changed(conn, {"Metadata": metadata()})
    inv.return_value(None)

def on_bus(conn, name):
    for i in node.interfaces:
        conn.register_object("/org/mpris/MediaPlayer2", i, method, get_prop, None)

Gio.bus_own_name(Gio.BusType.SESSION, f"org.mpris.MediaPlayer2.{suffix}",
                 Gio.BusNameOwnerFlags.NONE, on_bus, lambda *a: print("OWNED", flush=True), None)
GLib.MainLoop().run()
