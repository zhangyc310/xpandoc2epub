#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
p=docs/epub-audit/oracle
out=${1:?supply a new result directory}
mkdir "$out"
out=$(cd "$out" && pwd)
export PYTHONDONTWRITEBYTECODE=1
shasum -a 256 dist/manifest.json dist/pandoc.wasm | tee "$out/engine.sha256"
(cd docx-js && npm run build && node --test packages/ir-style/test/*.test.mjs)
bash docs/go-wazero/standalone/build.sh
(cd docs/go-wazero/standalone && CGO_ENABLED=0 go test .)
(cd "$p" && python3 -m unittest test_word)
node tests/unit/run-lua-probes.mjs
src=probe/C03-样式.docx
python3 "$p/style_sample.py" "$out/Echo.docx" "$src"
python3 "$p/style_sample.py" "$out/DefaultOn.docx" "$src" --default-on
inputs=("$out/Echo.docx" "$out/DefaultOn.docx" "$src")
dir="$out/final"
python3 docs/epub-audit/check.py "$dir" "${inputs[@]}"
python3 "$p/compare.py" "$dir" "${inputs[@]}"
node "$p/style_view.cjs" "$dir" "$dir/view" test
node "$p/style_view.cjs" "$dir" "$dir/default" test DefaultOn
python3 "$p/style_report.py" "$dir" "$out/report"
node "$p/style_underline.cjs" "$dir/audit" "$out/report"
