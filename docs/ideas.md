# Ideas (out of scope for v0.1)

- Weather
- Cricket scores
- Cab ETA
- Docker monitor (system monitors moved into the island dashboard, 2026-12-09)
- File drop zone
- AI assistant
- Settings beyond the basics

## File Drop Shelf: deferred quick actions (2026-12-09)

The Shelf has drag-and-drop (the GTK4 helper), clipboard and Send to Phone (GSConnect). These were
proposed and set aside; each should hide itself when its tool is missing:

- LocalSend (`localsend-cli send`, or launch `localsend_app` / Flatpak `org.localsend.localsend_app`)
- croc (`croc send`, show the code phrase in the island until the transfer ends)
- Zip the shelf into a timestamped `.zip`
- Compress images to WebP (`magick` / `convert`)
- OCR an image (`tesseract <file> stdout`) and copy the text
