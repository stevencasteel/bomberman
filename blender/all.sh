#!/usr/bin/env bash
# Bakes the cast and photographs the rooms into kitchen/public/kit. About half an hour on four cores.
#   PY   a Python with bpy 5.3 or later, OpenEXR, shapely, pillow and numpy   (pip install bpy OpenEXR shapely pillow numpy)
#   HDR  a folder with workshop.exr in it, from the npm package @pmndrs/assets
#   all.sh [room numbers, counting from 0]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); kit="$here/../kitchen/public/kit"; export HDR="${HDR%/}/" TMP_DIR="${TMP_DIR:-$(mktemp -d)}"; mkdir -p "$kit"
node --input-type=module -e "import { LEVELS } from '$here/../rooms/src/levels.ts'; console.log(JSON.stringify(LEVELS))" > "$TMP_DIR/rooms.json"
cd "$here"
[ $# -gt 0 ] || { set -- 0 1 2 3 4 6; for who in kettle old imp hat chest; do "$PY" bake.py "$who" "$kit"; done; }
for i in "$@"; do
  # One picture of the surroundings per colour of tray, for reflections.
  sky=; case $i in 0|6) sky=--sky ;; esac
  "$PY" rooms.py "$TMP_DIR/rooms.json" "$i" "$kit" "${WIDTH:-2048}" "${SAMPLES:-16}" $sky
done
