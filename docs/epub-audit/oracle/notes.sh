#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
A=docs/epub-audit
O=$A/oracle
D=${1:?supply a fresh output directory}
mkdir "$D"
py=${PYTHON:-python3}
"$py" -c 'from lxml import etree'
"$py" -B "$O/notes_sample.py" "$D/Notes.docx"
cmp "$D/Notes.docx" docx-js/packages/rich-objects/test/Notes.docx
(cd docx-js && npm run build && node --test packages/rich-objects/test/notes.test.mjs)
bash docs/go-wazero/standalone/build.sh
(cd docs/go-wazero/standalone && CGO_ENABLED=0 go test . && go vet ./...)
shasum -a 256 dist/manifest.json dist/pandoc.wasm >"$D/hashes.txt"
"$py" "$A/check.py" "$D/final-preview" --note-preview "$D/Notes.docx" probe/C11-*.docx
"$py" "$A/check.py" "$D/final" "$D/Notes.docx" probe/C11-*.docx
"$py" "$O/notes_audit.py" "$D"
"$py" - "$D" <<'PY'
from pathlib import Path
from zipfile import ZipFile
import sys
d=Path(sys.argv[1])
for p in (d/'final-preview').glob('*.epub'):
    with ZipFile(p) as z:z.extractall(d/'reader'/('final-preview-'+p.stem.split('-')[0]+'-'+p.stem.split('-')[-1]))
PY
node "$O/notes_view.cjs" "$D"
"$py" "$O/notes_verify.py" "$D"
