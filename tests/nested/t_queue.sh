# Queue -> island: an auto-expanding view expands on push and collapses when its timeout ends.
U=$UUID
gnome-extensions enable $U; wait_active; sleep 1
X='const e=Main.extensionManager.lookup("dynamic-island@snehangshu2002.github.io").stateObj;'
ev "$X const St=imports.gi.St; e._views.stub={autoExpand:true, expandedSize:[360,84], actor:new St.Widget({style_class:'stub'}), update(){}, setExpanded(){}, destroy(){this.actor.destroy();}}; 'stub'"
ev "$X e._queue.push({id:'t1',source:'test',priority:40,view:'stub',data:{},timeoutMs:3000,sticky:false}); 'pushed'"
sleep 1.2; ev "$X JSON.stringify([e._island.expanded, e._island.width, e._island.x, e._island._content.get_child()?.style_class])"
sleep 3; ev "$X JSON.stringify([e._island.expanded, e._island.width, e._island.x, e._queue.all.length])"
gnome-extensions disable $U; gnome-extensions enable $U; wait_active; gnome-extensions info $U | grep State
