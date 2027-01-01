#!/usr/bin/env bash
# Run at xpandoc root after building both converters.
set -euo pipefail
out=${1:?use a fresh evidence directory}
mkdir "$out"
o=docs/epub-audit/oracle
python3 -B docs/epub-audit/check.py "$out/books" probe/C09-*.docx
for engine in js go;do
  unzip -q "$out/books"/C09-*-"$engine".epub -d "$out/books/$engine"
done
node "$o/chart-view.cjs" "$out/books" "$out/report"
python3 -B "$o/chart_audit.py" "$out/books" "$out/report"
python3 -B "$o/chart_negative.py" "$out/books"
