#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
n=docs/epub-audit/composite
out=${1:?provide a fresh output path}
mkdir "$out"
python3 -B docs/epub-audit/check.py "$out" "$n/layers.docx" "$n/flow.docx"
python3 -B "$n/source.py" "$out"
node "$n/view.cjs" "$out"
python3 -B "$n/negative.py" "$out"
