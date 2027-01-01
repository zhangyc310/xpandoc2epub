#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
o=docs/epub-audit/oracle
t=docs/epub-audit/tables
out=${1:-$(mktemp -d)/tables}
mkdir -p "$(dirname "$out")"
mkdir "$out"
echo "$out"
export CGO_ENABLED=0 PYTHONDONTWRITEBYTECODE=1
(cd "$o" && python3 -m unittest test_grid)
(cd docx-js && npm run build && node --test packages/writers/test/*.test.mjs)
bash docs/go-wazero/standalone/build.sh
(cd docs/go-wazero/standalone && go test . && go vet ./...)
cp "$t"/{Grid,Wide}.docx "$out/"
python3 docs/epub-audit/check.py "$out/after" "$out"/{Grid,Wide}.docx
for file in "$out"/after/*.epub; do unzip -q "$file" -d "${file%.epub}"; done
node "$o/tables_view.cjs" "$out/after"
python3 "$o/tables_audit.py" "$out"
diff -u "$t/cells.csv" "$out/cells.csv"
