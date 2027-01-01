#!/usr/bin/env bash
# From xpandoc root, after verify.py has checked the 262 existing reports.
set -euo pipefail
out=${1:?audit output directory}
oracle=docs/epub-audit/oracle
python3 -B "$oracle/integrity_sample.py" "$out/Integrity.docx"
python3 docs/epub-audit/check.py "$out/privacy" "$out/Integrity.docx"
python3 -B "$oracle/integrity.py" "$out/privacy" "$out/Integrity.docx"
python3 -B "$oracle/integrity.py" "$out/final" "$out/Cascade.docx" probe/C??-*.docx sites-docx/tests/fixtures/legacy-math/*.docx
python3 -B "$oracle/integrity.py" "$out/batch" --batch
python3 -B "$oracle/integrity_verify.py" "$out"
