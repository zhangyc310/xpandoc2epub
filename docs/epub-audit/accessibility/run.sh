#!/bin/bash
# Run only on trusted project fixtures. OUT must not already exist.
set -euo pipefail
cd "$(dirname "$0")/../../.."
out=${1:?provide a fresh output directory}
mkdir "$out"
out=$(cd "$out" && pwd)
a=docs/epub-audit/accessibility
o=docs/epub-audit/oracle
python=${PYTHON:-python3}
export PYTHONDONTWRITEBYTECODE=1
"$python" -c 'import olefile,lxml,PIL'
node -e 'require("playwright")'
"${ACE:-ace}" --version
(cd docx-js && npm run build && node --test packages/{asset-pipeline,ooxml-reader,writers,rich-objects,math-engine,sdk}/test/*.test.mjs) >"$out/sdk.log" 2>&1
(cd docs/go-wazero/standalone && bash build.sh && CGO_ENABLED=0 go test ./...) >"$out/go.log" 2>&1
samples=($a/fixtures/{boundary,word,svg}.docx docs/epub-audit/relations/{graph,loop}.docx probe/C0{8,9}-*.docx probe/C13-*.docx sites-docx/tests/fixtures/legacy-math/{public-samples,fallbacks,structures}.docx)
"$python" docs/epub-audit/check.py "$out" "${samples[@]}"
bash "$a/ace.sh" "$out"
"$python" "$a/extract.py" "$out" "${samples[@]}"
node "$a/tree.cjs" "$out"
"$python" "$a/audit.py" "$out"
for test in chart_test graph_test metadata_test svg_test negative;do "$python" "$a/$test.py" "$out";done
"$python" "$a/verify.py" "$out"
"$python" "$a/evidence.py" "$out"
if [[ ${FULL:-1} = 1 ]];then
 for suite in chart relations math-visual;do bash "$o/$suite.sh" "$out/$suite" >"$out/$suite.log" 2>&1;done
fi
