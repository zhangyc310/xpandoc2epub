#!/usr/bin/env bash
# Run from xpandoc with both CLIs built and olefile 0.47 available.
set -euo pipefail
dir=${1:?fresh output directory}
mkdir "$dir"
o=docs/epub-audit/oracle
python3 -B "$o/math_complex.py" "$dir/Complex.docx"
python3 -B "$o/math_sample.py" "$dir/Math.docx"
python3 docs/epub-audit/check.py "$dir/books" "$dir/Complex.docx" "$dir/Math.docx" probe/C13*.docx \
  sites-docx/tests/fixtures/legacy-math/*.docx \
  tests/fixtures/*/{display-radical-subscript,footnotes-endnotes-styled,inline-fraction-spaces,math-only-no-body-size,math-surrounded-by-run-style,matrix-and-integral,namespace-prefix-w2}.docx
python3 -B "$o/mtef_report.py" "$dir/books" "$dir/results"
