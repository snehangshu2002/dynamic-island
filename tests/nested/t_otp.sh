# OTP provider with fake GSConnect-style notifications. Never prints a code: only true/false.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj;'
GS=org.gnome.Shell.Extensions.GSConnect
# GTK notifications need a matching .desktop file (GNOME 46 GtkNotificationDaemonAppSource).
mkdir -p $XDG_DATA_HOME/applications
for id in $GS org.example.OtherApp; do
  printf '[Desktop Entry]\nType=Application\nName=%s\nExec=true\nNoDisplay=true\n' "${id##*.}" > $XDG_DATA_HOME/applications/$id.desktop
done
# The shell notices new .desktop files after a short delay; until then it rejects the app's
# notifications (silently for the sender). Wait until it can see both apps.
# (ev prints `(true, '"false"')`, so match the quoted value, not the D-Bus success flag.)
for i in $(seq 60); do
  r=$(ev "const S=imports.gi.Shell; String(['$GS','org.example.OtherApp'].every(id => S.AppSystem.get_default().lookup_app(id + '.desktop')))")
  case $r in *'"true"'*) echo "apps visible after ${i}x0.5s"; break ;; esac; sleep 0.5
done
notify() { python3 "$HERE/fake_notify.py" "$@"; sleep 0.5; }
# Compare inside the shell; print only whether it matched.
is() { ev "$X const a=e._queue.all.find(a=>a.id==='otp'); String(a ? a.data.code === '$1' : 'no-otp')"; }
none() { ev "$X String(!e._queue.all.find(a=>a.id==='otp'))"; }
clear() { ev "$X e._otp.dismiss(); 'cleared'" >/dev/null; }
gnome-extensions enable $U; wait_active; sleep 1
echo "-- bank SMS via GSConnect";         notify $GS n1 "Messages" "AX-HDFCBK: 482913 is your OTP for login. Do not share it."; is 482913; clear
echo "-- split code 739-201";            notify $GS n2 "Messages" "Bank: Your verification code is 739-201"; is 739201; clear
echo "-- Google G- code";                notify $GS n3 "Messages" "G-512834 is your Google verification code."; is 512834; clear
echo "-- amount ignored, code chosen";   notify $GS n4 "Messages" "Rs 4500 debited. OTP 6071 for txn. Not you? Call 18001234567"; is 6071; clear
echo "-- no keyword: ignored";           notify $GS n5 "Messages" "Meeting moved to 1530 in room 4021"; none
echo "-- other app with OTP: ignored";   notify org.example.OtherApp n6 "Other" "Your OTP is 551177"; none
echo "-- same notification id updated";  notify $GS n1 "Messages" "AX-HDFCBK: 913377 is your OTP. Do not share."; is 913377; clear
echo "-- disable/enable, existing source still watched"
gnome-extensions disable $U; sleep 0.5; ev "$X String(e._otp)"
gnome-extensions enable $U; wait_active; sleep 0.5
ev "$X String(e._otp._sources.size)"
notify $GS n7 "Messages" "Your one-time passcode: 204816"; is 204816
echo "-- extractOtp cases"
ev "$X const f=e._otp.constructor.extractOtp; const cases=[['Use 8812 as your PIN',  '8812'], ['Total 12500.50 due', null], ['code 12345678', '12345678'], ['year 2024 code', '2024'], ['Your code: 123456789', null], ['\$2000 sent. Verify with 3311', '3311'], ['', null]]; JSON.stringify(cases.map(([t,want]) => f(t) === want))"
echo "-- no OTP text in the shell log"; grep -c -E "482913|739201|512834|6071|913377|204816" $LOG
