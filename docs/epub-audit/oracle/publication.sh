#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
dest=${1:-$(mktemp -d "$PWD/tmp-publication.XXXXXXXX")}
test ! -e "$dest/before" && test ! -e "$dest/after" || exit 2
mkdir -p "$dest"
echo "$dest"
cp -R docs/epub-audit/publication/before "$dest/"
(cd docx-js && npm run build && node --test packages/writers/test/*.mjs)
bash docs/go-wazero/standalone/build.sh
(cd docs/go-wazero/standalone && CGO_ENABLED=0 go test ./...)
oracle=docs/epub-audit/oracle
shasum -a 256 dist/manifest.json dist/pandoc.wasm
python3 "$oracle/publication.py" "$dest/after"
python3 docs/go-wazero/standalone/publication_media_test.py "$dest/after/海岸.docx" "$dest/after/海岸-go.epub"
bash "$oracle/publication-view.sh" "$dest/after"
python3 "$oracle/publication_report.py" "$dest"
