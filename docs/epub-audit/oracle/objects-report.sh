#!/bin/bash
set -euo pipefail
o=docs/epub-audit/oracle
dir=$1
python3 -B "$o/mtef_report.py" "$dir/math" "$dir" baseline
mv "$dir/before.csv" "$dir/formulas.csv"
mkdir "$dir/chart" "$dir/fallback"
python3 - "$dir" <<'PY'
import json,sys,shutil
from pathlib import Path
p=Path(sys.argv[1])
data=json.loads((p/'books/summary.json').read_text())
data['results']=[x for x in data['results'] if x['sample'].startswith('C09-')]
(p/'chart/summary.json').write_text(json.dumps(data))
for f in (p/'books').glob('C09*.epub'):
    shutil.copy(f,p/'chart')
PY
for e in js go; do
  unzip -q "$dir/chart/"*-"$e".epub -d "$dir/chart/$e"
  unzip -q "$dir/books/Objects-$e.epub" -d "$dir/$e"
done
node "$o/chart-view.cjs" "$dir/chart" "$dir/workbooks"
python3 -B "$o/chart_audit.py" "$dir/chart" "$dir/workbooks"
for e in js go; do
  unzip -q "$dir/math/fallbacks-$e.epub" -d "$dir/fallback/$e"
done
node "$o/object-view.cjs" "$dir" "$dir/fallback"
python3 -B "$o/object_audit.py" "$dir" "${2:-}"
