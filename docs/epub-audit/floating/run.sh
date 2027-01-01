#!/bin/bash
# Run after building both CLIs. Refuse to overwrite baseline evidence.
set -euo pipefail
cd "$(dirname "$0")/../../.."
out=${1:?new output directory required}
mkdir "$out"
h=docs/epub-audit/floating
python3 -B docs/epub-audit/check.py "$out" "$h/float.docx"
python3 -B "$h/check.py" "$out"
node "$h/view.cjs" "$out"
python3 -B "$h/negative.py" "$out"
python3 -B docs/epub-audit/check.py "$out/wrap" "$h/wrap/wrap.docx"
python3 -B "$h/check.py" "$out/wrap" --wrap
node "$h/view.cjs" "$out/wrap"
