#!/usr/bin/env bash
# Run at xpandoc root after building both converters.
set -euo pipefail
out=${1:?use a fresh evidence directory}
mkdir "$out"
o=docs/epub-audit/oracle
python3 -B docs/epub-audit/check.py "$out/books" probe/C08-*.docx
for engine in js go;do
  unzip -q "$out/books"/C08-*-"$engine".epub -d "$out/books/$engine"
done
node "$o/drawing-view.cjs" "$out/books" "$out/report"
python3 -B "$o/drawing_audit.py" "$out/books" "$out/report"
python3 -B "$o/drawing_negative.py" "$out/books"
