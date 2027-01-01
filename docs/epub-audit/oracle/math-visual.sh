#!/usr/bin/env bash
# From xpandoc root with both CLIs built. Use a fresh directory per run.
set -euo pipefail
out=${1:?provide a fresh directory}
mkdir "$out"
o=docs/epub-audit/oracle
python3 -B "$o/visual_math.py" sample "$out"
python3 docs/epub-audit/check.py "$out/books" "$out/"{Wide,Complex}.docx probe/C13*.docx \
  sites-docx/tests/fixtures/legacy-math/{extensions,structures,public-samples}.docx
python3 -B "$o/visual_math.py" index "$out/books"
node "$o/visual-math.cjs" "$out/books" "$out/results"
node "$o/math-wheel.cjs" "$out/books" "$out/results"
cp "$out/books/"{summary.json,audit.csv} "$out/results/"
python3 -B "$o/math_visual_verify.py" "$out/results"
