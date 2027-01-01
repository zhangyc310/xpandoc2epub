#!/usr/bin/env bash
# From xpandoc root. Uses already-built CLIs and a local Chrome/Playwright install.
set -euo pipefail
out=${1:?provide a fresh evidence directory}
mkdir -p "$(dirname "$out")"
mkdir "$out"
oracle=docs/epub-audit/oracle
node -e "require('playwright')"
python3 -B -m unittest discover "$oracle"
python3 "$oracle/sample.py" "$out/Cascade.docx"
samples=("$out/Cascade.docx" probe/C??-*.docx)
python3 docs/epub-audit/check.py "$out/final" "${samples[@]}" sites-docx/tests/fixtures/legacy-math/*.docx
python3 -B "$oracle/compare.py" "$out/final" "${samples[@]}" | tee "$out/results.txt"
python3 -B "$oracle/review89.py" "$out/final/audit"
node "$oracle/index-links.cjs" "$out/final/audit"
node "$oracle/wrap.cjs" "$out/final/audit"
python3 -B "$oracle/review592.py" "$out/final/audit"
python3 docs/epub-audit/fixtures.py "$out/batch" >"$out/batch.log"
python3 "$oracle/verify.py" "$out/final" "$out/batch"
bash "$oracle/integrity.sh" "$out"
node "$oracle/grid-capture.cjs" "$out/final/audit" "$out/cells.json"
python3 -B "$oracle/grid_verify.py" "$out"
python3 -B "$oracle/number_report.py" "$out" "$out/numbering.csv"
python3 -B "$oracle/number_sample.py" "$out/Numbers.docx"
python3 docs/epub-audit/check.py "$out/after" "$out/Numbers.docx"
python3 -B "$oracle/number_probe.py" "$out" after
python3 -B "$oracle/math_sample.py" "$out/Math.docx"
python3 docs/epub-audit/check.py "$out/final-probes" "$out/Math.docx"
python3 -B "$oracle/math_audit.py" "$out" "$out" "$out/math.csv"
