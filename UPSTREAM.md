# pandoc WASM vendoring record

Pin the patched Pandoc WebAssembly binary so the app can convert
documents in a Web Worker with no npm, no CDN, and no Node `fs`.

Treat `pandoc.wasm` as a **separate GPL program**. The host talks to it
only through stdin / virtual files. Haskell sources are not merged into
`js/core` or any other application module.

## Fixed versions

- Package: `pandoc-wasm` **1.1.0**
  - npm tarball: `https://registry.npmjs.org/pandoc-wasm/-/pandoc-wasm-1.1.0.tgz`
  - npm integrity: `sha512-IoWBsC/cbSZe71rcRtxXUxG+Auf8aGDHKYOQZA6OdwmUL2xdpQaqrSGhPa+6zfLdSar7cnyAmTWt6KU9n5kBjQ==`
  - tarball SHA-256: `693bf76c2365254378500a2370a5995ebeb5f859248784ea827eb687878614a2`
  - npm `gitHead`: `8955473ea57f4b9c3f5a6b3c3c9d2564e411deed`
  - repository: <https://github.com/pandoc/pandoc-wasm>
  - package license field: GPL-2.0-or-later (wrapper JS is MIT; wasm is Pandoc GPL)
- Pandoc WASM binary: **3.11** (patched source-build, not the npm 1.1.0 blob)
  - file: `pandoc.wasm` in this directory
  - upstream tag/commit: **3.11** / `b913622e1ff87c69ab8b1a606577122e220925cd`
  - patches: `patches/series` 0001–0006 (`docx_style_data`, default off)
  - build: GHC-WASI 9.12.4.20260731, then `wasm-opt -Oz --disable-compact-imports` (binaryen 132)
  - byte length: `58915648`
  - SHA-256: `487fba54af339caf1346072a8b10b096e6b729358aa590cf2f0b725e25df4b40`
  - corresponding source: <https://github.com/jgm/pandoc/tree/3.11> plus `patches/` here
- WASI host: `@bjorn3/browser_wasi_shim` **0.4.2**
  - npm tarball: `https://registry.npmjs.org/@bjorn3/browser_wasi_shim/-/browser_wasi_shim-0.4.2.tgz`
  - npm integrity: `sha512-/iHkCVUG3VbcbmEHn5iIUpIrh7a7WPiwZ3sHy4HZKZzBdSadwdddYDZAII2zBvQYV0Lfi8naZngPCN7WPHI/hA==`
  - tarball SHA-256: `9c0281520d0e99f027ec7c1c79b4036c0f8168ed9bf98aba19db4737a1333782`
  - npm `gitHead`: `4a55f2a519d0ddfa7e4609c42e0c9769c37c9ae8`
  - license: MIT OR Apache-2.0

JS host vendored on: `2026-09-02`. Binary replaced on: `2026-09-09`.

The npm `pandoc-wasm` 1.1.0 tarball still ships pandoc **3.10**. This tree
keeps that package’s MIT JS host (`pandoc.mjs` / `upstream/core.js`) and the
WASI shim, but **does not** use its `src/pandoc.wasm`. The wasm here is a
patched 3.11 GHC-WASI build with the same `convert` / `query` exports.

The GitHub GUI at pandoc.org loads wasm over the network and the official
`wasm/pandoc.js` imports the WASI shim from jsDelivr. This snapshot does
neither: wasm and the shim are files in this directory, loaded from the
current HTTP origin (or injected as bytes in Node).

## Files kept

| Path | Role |
| --- | --- |
| `pandoc.wasm` | Patched Pandoc 3.11 WASM binary |
| `pandoc-version.txt` | Upstream version pin (`3.11`) |
| `patches/` | Corresponding-source patch series on 3.11 |
| `pandoc.mjs` | Browser/Worker/Node ESM host: `ensure`, `convert`, `query` |
| `browser_wasi_shim/*.mjs` | `@bjorn3/browser_wasi_shim` 0.4.2 `dist/` ESM, renamed `.js` → `.mjs` so Node/Workers load it without a `package.json` |
| `LICENSE` | Combined notice |
| `licenses/*` | Full GPL, Pandoc COPYRIGHT, wrapper MIT, WASI MIT/Apache |
| `upstream/core.js` | Unmodified npm `src/core.js` |
| `upstream/index.browser.js` | npm browser entry (instantiates at import; **not used**) |
| `upstream/README.md` `CHANGELOG.md` `LICENSE` | npm docs/license snapshot |
| `upstream/package.json.upstream` | npm package.json record (not a package root) |
| `node-smoke.mjs` `SMOKE.md` | Local verification for S5/S6 |
| `SHA256SUMS` | SHA-256 of every kept file except itself |

## Files omitted

From `pandoc-wasm` 1.1.0:

- `index.js`, `src/index.js`, `src/index.node.js` — Node `fs`/`path`/`url` loaders and import-time WASM instantiate
- `package.json` as an npm package (this repo has no root `package.json`)
- demo, tests, download scripts

From `@bjorn3/browser_wasi_shim` 0.4.2:

- TypeScript sources, typings, tests, eslint/prettier/swc config
- `dist/tsconfig.tsbuildinfo`

Intentional packaging change: every `dist/*.js` file is stored as `*.mjs` and
internal `from "./foo.js"` specifiers are rewritten to `./foo.mjs`. No other
edits. This avoids a vendor `package.json` (`"type": "module"`) and the Node
typeless-package warning.

Haskell sources for Pandoc are **not** vendored in full. Corresponding
source is the 3.11 tag plus `patches/` in this directory.

## Runtime API (`pandoc.mjs`)

Named exports:

- `ensure(opts?)` → `Promise<void>` — lazy-load wasm, SHA-256 check, instantiate
- `convert(options, stdin, files)` → `{ stdout, stderr, warnings, files, mediaFiles }`
- `query(kind)` — `kind` is `"version"` / `"input-formats"` / … or the official `{ query, format? }` object
- `PANDOC_VERSION` (`"3.11"`)
- `WASM_SHA256`

`files` is `{ filename: string | Uint8Array | Blob }`. Nested paths such as
`media/foo.png` are written into WASI directories. Binary stdout (EPUB/DOCX
without `output-file`) is returned as `files.stdout` instead of throwing on
UTF-8 decode.

`ensure({ wasmBinary })` is for Node smoke tests that must not `fetch` a
`file:` URL. Browsers/Workers omit it and fetch `./pandoc.wasm` next to this
module. Do not instantiate WASM at module import.

A later IIFE (`js/reader/pandoc-runtime.js`, S5) should load this module from
`vendor/pandoc-wasm/pandoc.mjs` over `http://127.0.0.1:8742/`.

## How to upgrade

Binary (xpandoc / pandoc-plus tree, not npm):

1. Rebuild patched `dist/pandoc.wasm` (see that tree’s `docs/howto.md`).
   `wasm-opt` must use `-Oz --disable-compact-imports` (not `--all-features`).
2. Copy that file over `pandoc.wasm`. Copy `patches/series` and 0001–0006 if
   the series changed. Refresh `licenses/pandoc-COPYING.md` and
   `licenses/pandoc-COPYRIGHT` from the 3.11 tag.
3. Set `pandoc-version.txt`, `PANDOC_VERSION`, `WASM_SHA256` in `pandoc.mjs`,
   and `WASM_BYTES` in `js/reader/pandoc-worker.mjs`.
4. Rebuild `SHA256SUMS` and run the commands in `SMOKE.md`.

JS host / WASI shim (only if npm `pandoc-wasm` or the shim changes):

1. In `/tmp`: `npm pack pandoc-wasm@<ver>` and inspect `src/core.js`.
2. Diff `upstream/core.js` against the new `src/core.js`; port host changes
   into `pandoc.mjs` without adding `fs`/`path`/`url` or import-time instantiate.
3. If `dependencies["@bjorn3/browser_wasi_shim"]` changed, `npm pack` that
   version and replace `browser_wasi_shim/` plus its license files.

## mindmap5.3 DOCX style integration (2026-09-08)

- `filters/` is a pinned snapshot of the local xpandoc Lua implementation. See
  `filters/README.md` for source hashes, local table-context adaptation and licensing.
- `js/reader/docx-style.mjs` uses `docx+docx_style_data` → JSON → Lua → JSON → EPUB3.
  Generated CSS and extracted media are explicitly passed into the EPUB writer.
- `pandoc.mjs` returns Lua WASI fd 2 diagnostics in `result.stderr`, as well as
  Pandoc's virtual stderr file; stderr is reset for each conversion.
- The WASM binary and patches are unchanged. The application now enables the
  extension for new DOCX imports. Legacy recipes remain available for rebuilding.

## Legacy Math integration (2026-09-09)

The binary now includes patch 0006 (MTEF v3/v5) and the narrow texmath
0.13.2.2 MathML extension. `docx_style_data` remains optional; legacy math
parsing is also available in ordinary DOCX mode. The app keeps full MathML
in EPUB excerpts and permits only the converter’s finite layout styles.

See `corresponding-source/README.md` for frozen dependency inputs, original
and patched texmath archives, build manifests and reproducible build steps.
The app does not bundle xpandoc’s Node WMF/EMF preview converters. Already
renderable EPUB previews can be excerpted as embedded PNG assets.

The current GHC-WASI output uses WebAssembly exception references. Node
24.3.0 validation requires `--experimental-wasm-exnref`. Browser acceptance
is recorded in the application integration report; the CLI check alone
does not prove browser compatibility.
