#!/bin/bash
# Run after building both CLIs. Refuse to overwrite baseline evidence.
set -euo pipefail
cd "$(dirname "$0")/../../.."
out=${1:?new output directory required}
mkdir "$out"
h=docs/epub-audit/linked-pictures
python3 -B docs/epub-audit/check.py "$out" "$h/links.docx"
python3 -B "$h/check.py" "$out"
node "$h/view.cjs" "$out"
