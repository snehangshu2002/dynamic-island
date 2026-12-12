U=$UUID
count='Main.layoutManager.uiGroup.get_children().filter(a => a.has_style_class_name?.("di-island") && !a.has_style_class_name("di-island-secondary")).length'
echo "-- enable 1"; gnome-extensions enable $U; wait_active; gnome-extensions info $U | grep -E "State|Enabled"; ev "$count"
ev 'const i=Main.layoutManager.uiGroup.get_children().find(a=>a.has_style_class_name?.("di-island") && !a.has_style_class_name("di-island-secondary") && !a.has_style_class_name("di-island-secondary")); JSON.stringify([i.x,i.y,i.width,i.height,i.visible, Main.layoutManager.primaryMonitor.width])'
echo "-- disable"; gnome-extensions disable $U; sleep 1; gnome-extensions info $U | grep State; ev "$count"
echo "-- enable 2"; gnome-extensions enable $U; sleep 1; gnome-extensions info $U | grep State; ev "$count"
echo "-- disable/enable x3"; for i in 1 2 3; do gnome-extensions disable $U; gnome-extensions enable $U; done; sleep 1; ev "$count"
gnome-extensions info $U
