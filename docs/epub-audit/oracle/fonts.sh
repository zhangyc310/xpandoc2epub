#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
export PATH="$PATH:/opt/homebrew/bin" CGO_ENABLED=0 PYTHONDONTWRITEBYTECODE=1
p=docs/epub-audit/oracle
out=${1:?fresh directory}
mkdir "$out"
shasum -a 256 dist/{manifest.json,pandoc.wasm} > "$out/engine.sha256"
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
for file in manifest.json pandoc.wasm; do cmp dist/"$file" docs/go-wazero/standalone/assets/dist/"$file"; done
python3 "$p/font_sample.py" "$out/Fonts.docx"
for mode in true false; do
  python3 docs/epub-audit/check.py "$out/$mode" --embed-fonts=$mode "$out/Fonts.docx"
done
python3 "$p/font_unpack.py" "$out"
node "$p/font_view.cjs" "$out"
python3 "$p/font_report.py" "$out" docs/epub-audit/fonts/before
