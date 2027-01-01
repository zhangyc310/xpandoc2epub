#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
a=docs/epub-audit
out=${1:?new output directory}
mkdir "$out"
out=$(cd "$out" && pwd)
(cd docx-js && npm run build && node --test packages/rich-objects/test/drawings.test.mjs)
bash docs/go-wazero/standalone/build.sh
shasum -a 256 dist/manifest.json dist/pandoc.wasm > "$out/hashes.txt"
python3 -B "$a/check.py" "$out" "$a/geometry/ports.docx" "$a/geometry/tiles.docx"
python3 -B "$a/composite/source.py" "$out" --tiles
node "$a/composite/view.cjs" "$out" --tiles
python3 -B "$a/oracle/geometry.py" "$out"
node "$a/oracle/geometry-compare.cjs" "$out"
if [[ ${2:-} == --full ]]; then
  for name in composite mixed linked-pictures floating; do
    bash "$a/$name/run.sh" "$out/$name"
  done
  bash "$a/oracle/relations.sh" "$out/relations"
fi
