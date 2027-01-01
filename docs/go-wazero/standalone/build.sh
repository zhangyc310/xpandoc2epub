#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
node build.mjs
CGO_ENABLED=0 go build -mod=readonly -trimpath -o "${1:-xpandoc}" .
