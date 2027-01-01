#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
export PATH="$PATH:/opt/homebrew/bin" CGO_ENABLED=0 PYTHONDONTWRITEBYTECODE=1
p=docs/epub-audit/oracle
out=${1:?new output directory required}
mkdir "$out"
out=$(cd "$out" && pwd)
shasum -a 256 dist/manifest.json dist/pandoc.wasm | tee "$out/engine.sha256"
(cd docx-js && npm run build && node --test packages/ir-style/test/*.test.mjs packages/rich-objects/test/*.test.mjs)
bash docs/go-wazero/standalone/build.sh
(cd docs/go-wazero/standalone && go test .)
for file in manifest.json pandoc.wasm; do cmp dist/"$file" docs/go-wazero/standalone/assets/dist/"$file"; done
python3 "$p/type_sample.py" "$out/Type.docx"
python3 "$p/type_sample.py" "$out/Vertical.docx" --upright
inputs=("$out/Type.docx" probe/C14-*.docx probe/C16-*.docx)
python3 docs/epub-audit/check.py "$out/after" "${inputs[@]}"
python3 docs/epub-audit/check.py "$out/after/vertical" "$out/Vertical.docx"
python3 "$p/type_source.py" "$out/after" "${inputs[@]}"
python3 "$p/type_source.py" "$out/after/vertical" "$out/Vertical.docx"
node "$p/type_view.cjs" "$out/after" Type C14 C16
node "$p/type_view.cjs" "$out/after/vertical" Vertical
python3 "$p/type_report.py" "$out/after"
