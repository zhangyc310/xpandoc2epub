#!/usr/bin/env bash
set -euo pipefail
books=$1
out=$2
shift 2
for case in "$@"; do
  mkdir -p "$books/$case"
  for engine in js go; do
    unzip -oq "$books"/"$case"*-"$engine".epub -d "$books/$case/$engine"
  done
  node docs/epub-audit/oracle/drawing-view.cjs "$books/$case" "$out/$case" "$case"
done
