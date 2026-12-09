# OTP view: shows code, one-click copy, clipboard cleared only if unchanged. Prints only true/false.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj; const v=e._views?.otp; const St=imports.gi.St; const CB=St.ClipboardType.CLIPBOARD;'
GS=org.gnome.Shell.Extensions.GSConnect
mkdir -p $XDG_DATA_HOME/applications
printf '[Desktop Entry]\nType=Application\nName=GSConnect\nExec=true\nNoDisplay=true\n' > $XDG_DATA_HOME/applications/$GS.desktop
for i in $(seq 60); do
  r=$(ev "String(!!imports.gi.Shell.AppSystem.get_default().lookup_app('$GS.desktop'))"); case $r in *'"true"'*) break ;; esac; sleep 0.5
done
notify() { python3 "$HERE/fake_notify.py" $GS "$@"; sleep 0.6; }
view="$X const c=e._island._content.get_child(); JSON.stringify({exp:e._island.expanded, w:e._island.width, h:e._island.height, child:c?.style_class ?? null, codeShown: v._codeLabel.text === globalThis.__want, origin:v._origin.text, copied:v.actor.has_style_pseudo_class('copied'), otp: !!e._queue.all.find(a=>a.id==='otp')})"
want() { ev "globalThis.__want='$1'; 'ok'" >/dev/null; }
clipIs() { ev "$X St.Clipboard.get_default().get_text(CB, (c,t)=>{ globalThis.__clip = (t === globalThis.__want) ? 'holds-code' : (t ? 'other-text' : 'empty'); }); 'ok'" >/dev/null; sleep 0.3; ev 'globalThis.__clip'; }
setclip() { ev "$X St.Clipboard.get_default().set_text(CB, '$1'); 'ok'" >/dev/null; }
gnome-extensions enable $U; wait_active; sleep 1
ev "$X e._settings.set_int('otp-clipboard-clear-sec', 2); 'clear=2s'"
setclip "before"
echo "-- OTP arrives: island opens with the code"; want 482913; notify n1 "Messages" "AX-HDFCBK: 482913 is your OTP. Do not share."; ev "$view"
echo "-- tap code: copied"; ev "$X v._copyButton.emit('clicked', 1); 'ok'"; sleep 0.3; ev "$view"; clipIs
sleep 1.3; echo "-- after linger: dismissed, island idle"; ev "$view"
sleep 1; echo "-- after 2s: clipboard cleared"; clipIs
echo "-- user copies something else before the timeout: left alone"
want 739201; notify n2 "Messages" "Your verification code is 739-201"; ev "$X v._copyButton.emit('clicked', 1); 'ok'"; sleep 0.3; setclip "user-text"; sleep 2.5; clipIs
echo "-- close button dismisses without copying"; want 512834; notify n3 "Messages" "G-512834 is your Google verification code."; ev "$X v._closeButton.emit('clicked', 1); 'ok'"; sleep 0.3; ev "$view"; clipIs
echo "-- OTP outranks a running task, task returns after"
gdbus call --session -d io.github.snehangshu2002.DynamicIsland -o /io/github/snehangshu2002/DynamicIsland/Tasks -m io.github.snehangshu2002.DynamicIsland.Tasks.Start t1 "make" >/dev/null
sleep 0.3; want 204816; notify n4 "Messages" "Your one-time passcode: 204816"; ev "$X e._displayed().id"
ev "$X v._closeButton.emit('clicked', 1); 'ok'"; sleep 0.3; ev "$X e._displayed().id"
echo "-- clear disabled (0): code stays"; ev "$X e._settings.set_int('otp-clipboard-clear-sec', 0); 'ok'" >/dev/null
want 660011; notify n5 "Messages" "PIN 660011 for sign in"; ev "$X v._copyButton.emit('clicked', 1); 'ok'"; sleep 2.5; clipIs
echo "-- disable with a clear pending: cleared at once"; ev "$X e._settings.set_int('otp-clipboard-clear-sec', 60); 'ok'" >/dev/null
want 771122; notify n6 "Messages" "OTP 771122"; ev "$X v._copyButton.emit('clicked', 1); 'ok'"; sleep 0.3; clipIs
gnome-extensions disable $U; sleep 0.5; clipIs
ev 'JSON.stringify(Main.layoutManager.uiGroup.get_children().filter(a => a.style_class === "di-island").length)'
gnome-extensions enable $U; wait_active; sleep 0.5; want 334455; notify n7 "Messages" "Verification code 334455"; ev "$X const c=e._island._content.get_child(); JSON.stringify([c?.style_class, v._codeLabel.text === globalThis.__want])"
echo "-- no codes in the shell log"; grep -c -E "482913|739201|512834|204816|660011|771122|334455" $LOG
