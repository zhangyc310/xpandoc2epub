#!/usr/bin/env bash
# Apply patches/series onto a clean Pandoc 3.13 worktree.
# Fails if the tree is dirty or the series is already applied. No auto-resolve.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERIES="$ROOT/patches/series"
TARGET="${1:-$ROOT/upstream-3.13}"
EXPECTED_SHA="30b135468435dc4fbccfc2694508fa8e3e9ddc33"

usage() {
  echo "usage: $0 [UPSTREAM_WORKDIR]" >&2
  echo "  default UPSTREAM_WORKDIR: $ROOT/upstream-3.13" >&2
  exit 2
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
fi

if [[ ! -f "$SERIES" ]]; then
  echo "error: missing $SERIES" >&2
  exit 1
fi

if [[ ! -e "$TARGET/.git" ]]; then
  echo "error: $TARGET is not a git worktree" >&2
  exit 1
fi

if [[ ! -d "$TARGET" ]]; then
  echo "error: target directory does not exist: $TARGET" >&2
  exit 1
fi

cd "$TARGET"

head_sha="$(git rev-parse HEAD)"
if [[ "$head_sha" != "$EXPECTED_SHA" ]]; then
  # Allow a tree that already has *only* our series if the user re-runs
  # after a successful apply: that is still "already applied" below.
  # A different unrelated SHA is a hard error.
  if ! git merge-base --is-ancestor "$EXPECTED_SHA" HEAD 2>/dev/null; then
    echo "error: HEAD $head_sha is not 3.13 ($EXPECTED_SHA) or a descendant; refuse to apply" >&2
    exit 1
  fi
fi

if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
  echo "error: worktree is dirty; refuse to apply" >&2
  git status --porcelain | sed 's/^/  /' >&2
  exit 1
fi

if git rev-parse --verify MERGE_HEAD >/dev/null 2>&1 \
   || git rev-parse --verify CHERRY_PICK_HEAD >/dev/null 2>&1 \
   || [[ -d .git/rebase-merge || -d .git/rebase-apply ]]; then
  echo "error: rebase/merge/am already in progress; refuse to apply" >&2
  exit 1
fi

already() {
  echo "error: patches already applied (found $1); refuse to re-apply" >&2
  exit 1
}

if [[ -f src/Text/Pandoc/Readers/Docx/StyleData.hs ]]; then
  already "src/Text/Pandoc/Readers/Docx/StyleData.hs"
fi
if grep -q 'Ext_docx_style_data' src/Text/Pandoc/Extensions.hs 2>/dev/null; then
  already "Ext_docx_style_data in Extensions.hs"
fi
if git log --oneline "$EXPECTED_SHA"..HEAD 2>/dev/null | grep -q 'docx_style_data'; then
  already "docx_style_data commits on HEAD"
fi

PATCHES=()
while IFS= read -r line || [[ -n "$line" ]]; do
  case "$line" in
    ''|\#*) continue ;;
  esac
  PATCHES+=("$line")
done < "$SERIES"
if [[ ${#PATCHES[@]} -eq 0 ]]; then
  echo "error: series is empty" >&2
  exit 1
fi

ABS_PATCHES=()
for p in "${PATCHES[@]}"; do
  f="$ROOT/patches/$p"
  if [[ ! -f "$f" ]]; then
    echo "error: missing patch $f" >&2
    exit 1
  fi
  ABS_PATCHES+=("$f")
done

echo "checking patches against $TARGET (HEAD $head_sha) in series"
for p in "${ABS_PATCHES[@]}"; do
  if ! git apply --check "$p"; then
    echo "error: git apply --check failed for $(basename "$p") (no auto-resolve)" >&2
    git reset --hard HEAD >/dev/null
    git clean -fdq >/dev/null || true
    exit 1
  fi
  if ! git apply "$p"; then
    echo "error: git apply failed for $(basename "$p") (no auto-resolve)" >&2
    git reset --hard HEAD >/dev/null
    git clean -fdq >/dev/null || true
    exit 1
  fi
done
git reset --hard HEAD >/dev/null
git clean -fdq >/dev/null || true

# git am without --3way: conflicts fail instead of merging.
if ! git am --reject --committer-date-is-author-date "${ABS_PATCHES[@]}"; then
  echo "error: git am failed; run 'git am --abort' in $TARGET (no auto-resolve)" >&2
  exit 1
fi

echo "applied ${#ABS_PATCHES[@]} patches onto $TARGET"
git log --oneline -"${#ABS_PATCHES[@]}"
