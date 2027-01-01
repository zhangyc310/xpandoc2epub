#!/usr/bin/env bash
# Run from xpandoc after rebuilding both engines. Use Python 3 with Pillow.
set -euo pipefail
out=${1:?fresh output path}
mkdir "$out"
o=docs/epub-audit/oracle
h=docs/epub-audit/relations
run_suite() {
  local name=$1
  shift
  "${PYTHON:-python3}" -B docs/epub-audit/check.py "$out/$name" "$@"
  local cases=(graph C08)
  if [[ $name == loop ]]; then cases=(loop); fi
  bash "$o/relation-view.sh" "$out/$name" "$out/$name-report" "${cases[@]}"
  "${PYTHON:-python3}" -B "$o/relation_audit.py" "$out/$name" "$out/$name-report"
  node "$o/relation-magnify.cjs" "$out/$name" "$name" "$out/$name-report"
}
run_suite graph "$h/graph.docx" probe/C08-*.docx
run_suite loop "$h/loop.docx"
