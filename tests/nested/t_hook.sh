# Shell hook: real interactive bash and zsh drive the tasks service; record every task state.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj;'
gnome-extensions enable $U; wait_active; sleep 1
# The hook reads this via gsettings --schemadir (temp dconf, not the real one).
ev "$X e._settings.set_int('task-threshold-sec', 1); 'ok'"
export DI_HOOK="$HERE/../../tools/shell-hook.sh"
rec="$X globalThis.__diLog=new Set(); globalThis.__diRecId=e._queue.connect('changed', ()=>{ for (const a of e._queue.all.filter(a=>a.source==='tasks')) __diLog.add(JSON.stringify([a.data.state, a.data.command, a.data.exitCode ?? null])); }); 'rec'"
dump="$X JSON.stringify([...__diLog])"
stoprec="$X e._queue.disconnect(__diRecId); __diLog=null; 'stopped'"
for sh in bash zsh; do
  echo "===== $sh"
  ev "$rec"
  if [ $sh = bash ]; then
    HISTFILE=$T/bash_hist bash --norc -i < "$HERE/shell_script.txt" > $T/$sh.out 2> $T/$sh.err &
  else
    # zsh only runs preexec/precmd with a terminal, so give it a pty.
    HISTFILE=$T/zsh_hist script -qfec "zsh -f -i" /dev/null < "$HERE/shell_script.txt" > $T/$sh.out 2> $T/$sh.err &
  fi
  P=$!
  sleep 2.2; echo "-- mid 'sleep 2.2' (should be running)"; ev "$X JSON.stringify(e._queue.all.filter(a=>a.source==='tasks').map(a=>[a.data.state,a.data.command]))"
  wait $P; echo "exit=$?"; sleep 1
  echo "-- every task state seen:"; ev "$dump"
  echo "-- stdout:"; grep -a -E "threshold=|quoted" $T/$sh.out | tr -d '\r' | grep -v -E "echo|source"
  echo "-- job notices / errors:"; cat $T/$sh.out $T/$sh.err | tr -d '\r' | grep -a -E '^\[[0-9]+\] [0-9]+|rror|not found' | head -5; echo "(end)"
  ev "$stoprec"
  sleep 8.5
done
echo "===== terminal closed mid-command: task cleared"
ev "$X JSON.stringify(e._queue.all.filter(a=>a.source==='tasks').map(a=>a.data.command))"
( printf 'source "$DI_HOOK"\nsleep 30\n'; sleep 20 ) | HISTFILE=$T/h4 bash --norc -i > /dev/null 2>&1 & 
HB=$!
sleep 2.5; ev "$X JSON.stringify(e._queue.all.filter(a=>a.source==='tasks').map(a=>[a.data.state,a.data.command]))"
# Reap it like a terminal emulator would; a zombie still answers kill -0.
kill -9 $HB; wait $HB 2>/dev/null; sleep 6.5
ev "$X JSON.stringify(e._queue.all.filter(a=>a.source==='tasks').map(a=>[a.data.state,a.data.command]))"
echo "===== extension not running: hook stays silent"
gnome-extensions disable $U; sleep 0.5
printf 'source "$DI_HOOK"\nsleep 1.3\nexit\n' | HISTFILE=$T/h3 bash --norc -i > $T/off.out 2> $T/off.err; echo "exit=$?"; grep -E '^\[[0-9]+\]|rror' $T/off.err; echo "(end)"
echo "===== non-interactive shell: hook does nothing"
bash -c 'source "$DI_HOOK"; echo "loaded=${__di_loaded:-no}"'
gnome-extensions enable $U; wait_active
