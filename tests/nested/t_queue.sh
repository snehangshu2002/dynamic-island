U=$UUID
gnome-extensions enable $U; wait_active; sleep 1
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj;'
ev "$X e._queue.push({id:'t1',source:'test',priority:10,view:null,data:{},timeoutMs:3000,sticky:false}); 'pushed'"
sleep 1.2; ev "$X JSON.stringify([e._island.expanded, e._island.width, e._island.x])"
sleep 3; ev "$X JSON.stringify([e._island.expanded, e._island.width, e._island.x, e._queue.all.length])"
gnome-extensions disable $U; gnome-extensions enable $U; sleep 0.5; gnome-extensions info $U | grep State
