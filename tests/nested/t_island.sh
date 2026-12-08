# `island run` wrapper: immediate running state, exit code passthrough, progress, stdin, hook dedupe.
U=$UUID
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj;'
export PATH="$HERE/../../tools:$PATH"
tasks="$X JSON.stringify(e._queue.all.filter(a=>a.source==='tasks').map(a=>[a.data.state, a.data.command, a.data.progress ?? null, a.data.exitCode ?? null]))"
rec="$X globalThis.__diLog=new Set(); globalThis.__diRecId=e._queue.connect('changed', ()=>{ for (const a of e._queue.all.filter(a=>a.source==='tasks')) __diLog.add(JSON.stringify([a.data.state, a.data.command, a.data.progress ?? null, a.data.exitCode ?? null])); }); 'rec'"
dump="$X const r=JSON.stringify([...__diLog]); e._queue.disconnect(__diRecId); r"
gnome-extensions enable $U; wait_active; sleep 1
ev "$X e._settings.set_int('task-threshold-sec', 1); 'ok'"
echo "-- failing command: running at once, failure flash, exit code passed through"
island run sh -c 'sleep 1.5; exit 4' & P=$!; sleep 0.5; ev "$tasks"; wait $P; echo "island exit=$?"; ev "$tasks"
sleep 8.5
echo "-- progress from inside the command"
ev "$rec"; island run sh -c 'island progress 0.25; sleep 0.4; island progress 1; sleep 0.8'; echo "exit=$?"; ev "$dump"
sleep 4.5
echo "-- short command: shown, then no flash"; island run true; echo "exit=$?"; sleep 0.3; ev "$tasks"
echo "-- quoting and stdin pass through"; echo "piped-in" | island run sh -c "cat; echo \"a'b\\\\c\""; echo "exit=$?"
echo "-- command not found -> 127"; island run no-such-cmd-xyz 2>/dev/null; echo "exit=$?"
echo "-- '--' separator"; island run -- sh -c 'exit 0'; echo "exit=$?"
echo "-- bad progress value"; island progress abc 2>/dev/null; echo "exit=$?"
sleep 1
echo "-- hook in interactive bash does not double-report island run"
ev "$rec"
printf 'source "%s"\nisland run sleep 1.4\nexit\n' "$HERE/../../tools/shell-hook.sh" | HISTFILE=$T/hh PATH="$PATH" bash --norc -i >/dev/null 2>&1
sleep 1; ev "$dump"
sleep 4.5
echo "-- extension disabled: command still runs normally, fast"
gnome-extensions disable $U; sleep 0.5
s=$(date +%s%N); island run sh -c 'echo ran; exit 3'; echo "exit=$? took_ms=$(( ($(date +%s%N)-s)/1000000 ))"
gnome-extensions enable $U; wait_active
