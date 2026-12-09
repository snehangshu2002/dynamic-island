# A plain GTK4 window filling the screen, so test clicks land on a real Wayland client.
import gi
gi.require_version('Gtk', '4.0')
from gi.repository import Gtk

def on_activate(app):
    win = Gtk.ApplicationWindow(application=app, title='di-fake-window')
    win.maximize()
    win.present()

app = Gtk.Application(application_id='io.github.di.FakeWindow')
app.connect('activate', on_activate)
app.run(None)
