#!/usr/bin/env bash
# Shared ground plan -> modelled and light-baked dome in web/public/models
set -e -o pipefail
cd "$(dirname "$0")/.."
BLENDER="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
R="$(pwd -W 2>/dev/null || pwd)"; O=assets/build/stadium; mkdir -p "$O" web/public/models
(cd web && node ../blender/export-plan.mjs ../assets/build/plan.json)
"$BLENDER" -b --python-exit-code 1 --python blender/build_stadium.py -- "$R/assets/build/plan.json" "$R/$O" $1 2>&1 | grep -E "Error|line [0-9]+,|levels|DONE"
cd web; T="npx --silent gltf-transform"
$T weld ../$O/stadium_raw.glb ../$O/a.glb >/dev/null
$T meshopt ../$O/a.glb public/models/stadium.glb --level medium >/dev/null
node -e "
const s=require('module').createRequire(process.cwd()+'/node_modules/@gltf-transform/cli/package.json')('sharp');
(async()=>{for(const [n,q] of [['light',92],['fieldlight',92]]) await s('../$O/'+n+'.png').webp({quality:q}).toFile('public/models/'+n+'.webp')})()"
cp ../$O/stadium.json public/models/
ls -la public/models
