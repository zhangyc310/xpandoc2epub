#!/usr/bin/env bash
# Keep toolchain exports local to the build and preserve the caller's Node.
set -e
node_bin="$(command -v node)"
builder="$(dirname "$0")/build.mjs"

case "${1:-}" in
  -h|--help) exec "$node_bin" "$builder" "$@" ;;
esac

if ! command -v wasm32-wasi-ghc >/dev/null 2>&1 && [[ -r "$HOME/.ghc-wasm/env" ]]; then
  source "$HOME/.ghc-wasm/env"
fi

for tool in wasm32-wasi-ghc wasm32-wasi-cabal wasm-opt; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Build failed: $tool is missing from PATH. Load the locked GHC-WASI environment (see docs/howto.md, section 1.3)." >&2
    exit 3
  fi
done

exec "$node_bin" "$builder" "$@"
