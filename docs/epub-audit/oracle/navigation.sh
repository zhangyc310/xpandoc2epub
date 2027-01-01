#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
o=docs/epub-audit/oracle
out=${1:?supply a new output directory}
mkdir "$out"
out=$(cd "$out" && pwd)
shasum -a 256 dist/manifest.json dist/pandoc.wasm | tee "$out/engine.sha256"
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
python3 -B "$o/navigation_sample.py" "$out/Nav.docx"
samples=(probe/C10-域与引用.docx "$out/Nav.docx")
for phase in before after; do
  target="$out/$phase"
  python3 -B docs/epub-audit/check.py "$target" "${samples[@]}"
  python3 -B "$o/navigation.py" "$target" "${samples[@]}"
  node "$o/index-links.cjs" "$target"
  node "$o/navigation-view.cjs" "$target"
done
python3 -B "$o/navigation_report.py" "$out"
cp "$out/engine.sha256" "$out/report/"
