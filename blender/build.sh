#!/usr/bin/env bash
# Mixamo sources -> compressed web/public/models/player.glb   usage: blender/build.sh <preview_dir>
set -e
cd "$(dirname "$0")/.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
R="$(pwd -W 2>/dev/null || pwd)"
mkdir -p assets/build web/public/models
"$BLENDER" -b --python blender/build_player.py -- "$R/assets/mixamo" "$R/assets/build/raw.glb" $1 2>&1 | grep -E "Error|line [0-9]|EXPORTED|omitted|KEY" || true
cd web
T="npx --silent gltf-transform"
$T resize ../assets/build/raw.glb ../assets/build/a.glb --width 1024 --height 1024 >/dev/null
$T webp ../assets/build/a.glb ../assets/build/b.glb --quality 88 >/dev/null
$T resample ../assets/build/b.glb ../assets/build/c.glb >/dev/null
$T meshopt ../assets/build/c.glb public/models/player.glb --level medium >/dev/null
ls -la public/models/player.glb
