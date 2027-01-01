#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
m=docs/epub-audit/mixed
out=${1:?new directory required}
bash "$m/stage.sh" "$out"
node "$m/contour.cjs" "$out"
python3 -B "$m/negative.py" "$out"
python3 -B docs/epub-audit/check.py "$out/notch" "$m/notch.docx"
python3 -B "$m/notch_audit.py" "$out/notch"
node "$m/notch-view.cjs" "$out/notch"
