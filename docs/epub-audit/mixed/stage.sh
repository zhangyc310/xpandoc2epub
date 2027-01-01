#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
m=docs/epub-audit/mixed
n=docs/epub-audit/composite
out=$1
shift
mkdir "$out"
python3 -B docs/epub-audit/check.py "$out" "$m"/{mix,gap,contour}.docx
python3 -B "$n/source.py" "$out" --mixed
node "$n/view.cjs" "$out" --mixed "$@"
