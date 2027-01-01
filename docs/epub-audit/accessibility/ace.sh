#!/bin/bash
set -eu
for f in "$1"/*.epub; do
  d="${f%.epub}.ace"
  "${ACE:-ace}" -o "$d" "$f" >"$d.log" 2>&1 || test -s "$d/report.json"
done
