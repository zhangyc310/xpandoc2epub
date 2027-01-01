set -eu
mkdir -p "$1/reader"
for f in "$1"/*.epub; do
  name=$(basename "$f" .epub)
  python3 -m zipfile -e "$f" "$1/reader/$name"
done
node docs/epub-audit/oracle/publication-view.cjs "$1"
