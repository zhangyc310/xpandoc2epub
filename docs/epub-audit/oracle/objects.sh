#!/bin/bash
# Run from the xpandoc root. Never reuse a previous evidence directory.
set -euo pipefail
out=${1:?fresh output directory}
mkdir "$out"
o=docs/epub-audit/oracle
python3 - <<'PY'
from pathlib import Path
from hashlib import sha256
import json
p=Path("dist/manifest.json").read_bytes()
assert sha256(p).hexdigest()=="59b1e0ae1606132718c90d8fe9bac69edc1d6220e8a868230a99de911eab49f3"
assert sha256(Path("dist/pandoc.wasm").read_bytes()).hexdigest()==json.loads(p)["sha256"]
PY
(cd docx-js && npm run build && node --test packages/ooxml-reader/test/*.test.mjs)
bash docs/go-wazero/standalone/build.sh
(cd docs/go-wazero/standalone && CGO_ENABLED=0 go test ./...)
cp docs/epub-audit/embedded-objects/before/Objects.docx "$out/"
python3 docs/epub-audit/check.py "$out/books" "$out/Objects.docx" probe/C09-*.docx
python3 docs/epub-audit/check.py "$out/math" sites-docx/tests/fixtures/legacy-math/*.docx
bash "$o/objects-report.sh" "$out"
