# DEV-00 — Toolchain audit and baseline freeze

Date: 2026-09-07 (host local). Workspace: `xpandoc/`.
Scope: lock the **Pandoc 3.11 + local Wasmtime** toolchain for pandoc-plus.
This file is evidence, not a release. Items marked **UNLOCKED** must block an official `pandoc-plus` / patched `pandoc.wasm` release (taskbook DEV-00).

This pass did **not** clone `jgm/pandoc`, did **not** install GHC/ghcup/cabal, and did **not** write application source. Official `pandoc.wasm` was downloaded to `/tmp` only (not `dist/`). Wasmtime **was** installed via Homebrew.

Companion draft (not final): [`build-lock.draft.json`](build-lock.draft.json).

---

## 1. Host (verified)

| Fact | Value |
| --- | --- |
| OS | macOS 15.7.3 (Build 24G419), Darwin 24.6.0 |
| Arch | arm64 (`Apple M1 Max`) |
| RAM | 64 GiB (`hw.memsize` = 68719476736) |
| Disk | ~722 GiB free on `/System/Volumes/Data` |

`llvm@21` is present (`Homebrew clang 21.1.8`, `/opt/homebrew/opt/llvm@21`) and is **not** a GHC wasm / wasi-sdk toolchain. Do not use it to `make pandoc.wasm`.

---

## 2. Lock table

| Tool | Version | Source URL | Locked? | Install evidence |
| --- | --- | --- | --- | --- |
| Host native pandoc | **3.11** (`+server +lua`, Lua 5.4) | Homebrew formula `pandoc`; cellar `/opt/homebrew/Cellar/pandoc/3.11`. Upstream tag <https://github.com/jgm/pandoc/releases/tag/3.11> | **yes** (host CLI). Not the WASM engine. | `/opt/homebrew/bin/pandoc --version` → `pandoc 3.11`. Binary SHA-256 `fc85ab14569f4fe4213ec927800711d9758102b95f93d4f006f7c005d748eedc` (cellar symlink target). |
| Official `pandoc.wasm` (GitHub asset) | **3.11** | See §3 | **yes** (bytes of this asset). **no** as patched project engine. | Unpacked to `/tmp/pandoc.wasm`. Guest `--version` runs under Wasmtime 48.0.1. SHA-256 `44829227ac8f74fb57387d12ac7e347e89fa851510e089263d27f5af2e266332`. |
| Pandoc git tag 3.11 | commit `b913622e1ff87c69ab8b1a606577122e220925cd` | <https://github.com/jgm/pandoc/tree/3.11> | **yes** (tag → commit). | GitHub git ref `refs/tags/3.11` object type `commit`. |
| Wasmtime CLI | **48.0.1** (`7bac2c277` 2026-08-24) | Homebrew `wasmtime`; upstream <https://github.com/bytecodealliance/wasmtime/releases/tag/v48.0.1> | **yes** (this host). | Installed this session: `brew install wasmtime`. `/opt/homebrew/bin/wasmtime --version` → `wasmtime 48.0.1 (7bac2c277 2026-08-24)`. Cellar binary SHA-256 `754f2c11fba75ae06de291ad2d87f3c6d3d2140997228552490bf90cbd3b3ca0`. |
| Node | **v25.1.0** (Current, nvm) | <https://nodejs.org/> nvm `v25.1.0` | **yes** as host wrapper interpreter. **no** as `engines` pin (see §7). | `node --version` → `v25.1.0`. Path: `~/.nvm/versions/node/v25.1.0/bin/node`. |
| Java (EPUBCheck host) | OpenJDK **23.0.2** | `/Users/zhangyingchun/Library/Java/JavaVirtualMachines/openjdk-23.0.2/Contents/Home` | **yes** as this host JRE. | `/usr/bin/java -version` → `openjdk 23.0.2`. Ran EPUBCheck 5.3.0 successfully. |
| EPUBCheck | **5.3.0** | <https://github.com/w3c/epubcheck/releases/tag/v5.3.0> | **yes** (artifact identity). **no** as repo-vendored copy. | Zip SHA-256 `6c07e68584b2e2ce2f89fe06e1246dfead3eb36b46b340e7d93524f29dcff6c5`. `java -jar epubcheck.jar --version` → `EPUBCheck v5.3.0` (unpacked under `/tmp/xpandoc-dev00/`, not in git). |
| rustc / cargo | 1.95.0 | `~/.cargo/bin` | n/a (unused). | Present; Wasmtime was poured from a bottle, not built from source. |
| Parent Reader vendor WASM | pandoc **3.10** | `../vendor/pandoc-wasm/pandoc.wasm` | **yes** as parent app pin. **not** the 3.11 baseline. | SHA-256 `b47c9de52b5b45f103c2dac6fea52591aeafe3dd6cafed13331b67575233a2ff`. **Does not run** on Wasmtime 48.0.1 (legacy EH). |
| GHC (native) | — | — | **UNLOCKED** | `ghc` / `ghcup` / `cabal` not in `PATH`. |
| GHC wasm (`wasm32-wasi-ghc`) | unknown | ghc-wasm-meta (see §5) | **UNLOCKED** | Not installed. Official 3.11 wasm CI job is commented out. |
| `wasm32-wasi-cabal` + index-state | none | pandoc 3.11 `cabal.project` has **no** `index-state` | **UNLOCKED** | `make pandoc.wasm` runs `wasm32-wasi-cabal update` (non-reproducible). |
| `wasm-opt` / binaryen | unknown for the 3.11 asset; meta **today** ships **version_132** | <https://github.com/WebAssembly/binaryen/releases/tag/version_132> | **UNLOCKED** | Not on `PATH`. ghc-wasm-meta `autogen.json` (2026-09-07) points at binaryen 132; that is **current meta**, not proof of how `pandoc-3.11.wasm.zip` was optimized. |
| wasi-sdk | unknown | bundled by ghc-wasm-meta | **UNLOCKED** | Not installed. |
| texmath (declared) | `>= 0.13.2.2 && < 0.14`; stack extra-dep **0.13.2.2** | pandoc 3.11 `pandoc.cabal` / `stack.yaml` | **partial** | Version **range** known from tag 3.11 sources. No cabal freeze of the wasm build. |
| pandoc-types (declared) | `>= 1.23.1.2 && < 1.24`; stack extra-dep **1.23.1.2** | same | **partial** | Same as texmath. |
| Lua (guest) | Lua **5.4** (hslua; wasm `cabal.project` pins git tag `lua-2.3.4`) | pandoc 3.11 `cabal.project` wasm stanza | **partial** | Official wasm `--version` prints `Scripting engine: Lua 5.4`. `--lua-filter` runs. `pandoc lua` subcommand does **not**. See §3.3. |

---

## 3. Official Pandoc 3.11 WASM asset

### 3.1 GitHub release file

Release: <https://github.com/jgm/pandoc/releases/tag/3.11>
Published: 2026-08-29T00:52:49Z.

| Field | Value |
| --- | --- |
| Exact filename | **`pandoc-3.11.wasm.zip`** |
| Download URL | <https://github.com/jgm/pandoc/releases/download/3.11/pandoc-3.11.wasm.zip> |
| Zip size | 16 415 572 bytes (15.66 MiB) |
| Zip SHA-256 | `bd856c19094f5333ee92f239dd93d288a05429f1d957efef1c37e7bb97ac14bd` |
| Zip layout | `pandoc-wasm/pandoc.wasm`, `pandoc-wasm/COPYING.md`, `pandoc-wasm/COPYRIGHT` |
| `pandoc.wasm` size | 59 163 604 bytes (56.42 MiB) |
| `pandoc.wasm` SHA-256 | `44829227ac8f74fb57387d12ac7e347e89fa851510e089263d27f5af2e266332` |
| Local copies this pass | `/tmp/xpandoc-dev00/pandoc-3.11.wasm.zip`, unpacked wasm at `/tmp/pandoc.wasm` (**not** `dist/`) |

Naming note: 3.10 used `pandoc-3.10.wasm.zip`; 3.10.2 used `pandoc-wasm-3.10.2.zip`; **3.11 is `pandoc-3.11.wasm.zip` again**.

Corresponding source: tag `3.11` = commit `b913622e1ff87c69ab8b1a606577122e220925cd`.
Hackage: <https://hackage.haskell.org/package/pandoc-3.11>.

### 3.2 Guest identity under Wasmtime 48.0.1

```text
$ /opt/homebrew/bin/wasmtime run --argv0=pandoc -- /tmp/pandoc.wasm --version
pandoc 3.11
Features: -server -lua
Scripting engine: Lua 5.4
```

WASI imports: **30 functions**, all from **`wasi_snapshot_preview1`** (WASIp1 / snapshot 1). No `wasi:cli` component imports, no JSFFI. This is a WASI **command module** (`_start`).

`wasmtime compile /tmp/pandoc.wasm` succeeded (AOT `.cwasm` ~423 MiB in `/tmp`). Parent **3.10** vendor wasm **fails** on the same runtime:

```text
Error: failed to compile: ... legacy_exceptions feature required for try instruction
```

3.11 changelog records the wasmtime EH fix (`#11787`). 3.11 `cabal.project` wasm stanza includes `-optc-wasm-use-legacy-eh=false`.

### 3.3 Lua: filters vs CLI flag

Empirical on the **official** 3.11 wasm:

| Probe | Result |
| --- | --- |
| `--lua-filter=id.lua` writing `LUA_OK` to stderr | **works** (exit 0, HTML out, `LUA_OK` on stderr) |
| subcommand `lua -e '...'` | **fails**: `Pandoc not compiled with Lua interpreter support.` |
| `--version` `Features:` | `-server -lua` |

`pandoc-cli.cabal` `flag lua` (default True) switches the `pandoc lua` CLI extra; wasm `cabal.project` asks for `pandoc-cli` flags `+lua -repl -server`. The GitHub zip still reports `-lua` and rejects `pandoc lua`, but **Lua filters run**. For pandoc-plus, `--lua-filter` is the needed path; treat `Features: -lua` as a **release-artifact quirk to re-check on the first `make pandoc.wasm`**, not as “Lua is absent”.

`-server` is expected (HTTP disabled for wasm).

---

## 4. Wasmtime

### 4.1 Version and install

Latest stable at audit time: **v48.0.1** (GitHub + Homebrew formula, not the 49.0.0-rc).

Installed this session, non-interactive:

```sh
HOMEBREW_NO_AUTO_UPDATE=1 NONINTERACTIVE=1 brew install wasmtime
```

| Path | Role |
| --- | --- |
| `/opt/homebrew/opt/wasmtime/bin/wasmtime` | Homebrew 48.0.1 cellar binary (prefer this in scripts) |
| `/opt/homebrew/bin/wasmtime` | symlink → Cellar 48.0.1 |
| `/Users/zhangyingchun/.local/bin/wasmtime` | **shadows** Homebrew in default `PATH`; same `--version` string, **different** bytes |

`--version` (both binaries): `wasmtime 48.0.1 (7bac2c277 2026-08-24)`.

SHA-256:

- Homebrew cellar: `754f2c11fba75ae06de291ad2d87f3c6d3d2140997228552490bf90cbd3b3ca0`
- `~/.local/bin/wasmtime`: `cbede0f97d776aa5f3f32617ef94e1e6ccf24a6c25678f43ac012501329db457`

Official macOS arm64 tarball (if we stop using brew later):

- <https://github.com/bytecodealliance/wasmtime/releases/download/v48.0.1/wasmtime-v48.0.1-aarch64-macos.tar.xz>
- SHA-256 `88cc08b395fbfb960b99f355a81224af975679b8a5f4b74a51d59e5e34b20dcd`

License: **Apache-2.0 WITH LLVM-exception** (Homebrew `license` field; upstream `LICENSE` contains the LLVM exception appendix).

Docs: <https://docs.wasmtime.dev/cli-options.html>, <https://docs.wasmtime.dev/cli-install.html>.

### 4.2 WASI preview and CLI flags

- Guest module: **WASIp1** (`wasi_snapshot_preview1`).
- Wasmtime 48 default: `-S preview2=true` — Preview1 imports are served by the **Preview2 host implementation** (compatibility). `-S preview2=false` selects the legacy Preview1 host. Default is fine for this module.
- Directory grant: `--dir <HOST_DIR[::GUEST_DIR]>`. Bare `HOST_DIR` uses the same path in the guest; `HOST::GUEST` remaps.
- `--dir` is **not** a fine-grained read-only mount. Only preopen disposable scratch (taskbook 7.1).
- Stdio is inherited by default (`-S inherit-stdin/stdout/stderr`).

### 4.3 Argument order (confirmed)

**Runtime flags MUST come before the wasm path.** Everything after the wasm path is guest argv.

Documented:

```text
wasmtime --dir . foo.wasm          # --dir is a Wasmtime flag
wasmtime foo.wasm --dir .          # --dir is passed to the guest (wrong)
```

Empirical with pandoc 3.11 wasm:

```text
# WRONG: extra "--" *after* the wasm path is a *pandoc* end-of-options.
# "--version" is then a filename.
wasmtime run --argv0=pandoc /tmp/pandoc.wasm -- --version
# → WARNING markdown; "--version: withBinaryFile: does not exist"

# WRONG: --dir after wasm is a pandoc unknown option.
wasmtime run -- /tmp/pandoc.wasm --dir=. in.md
# → Unknown option --dir.  exit 6

# RIGHT: Wasmtime options, then optional "--", then wasm, then pandoc args.
cd /absolute/scratch
wasmtime run --dir=. -- /tmp/pandoc.wasm in.md -t html -o out.html

wasmtime run --argv0=pandoc -- /tmp/pandoc.wasm --version
wasmtime run --dir="$PWD"::/ -- /tmp/pandoc.wasm README.md -o README.rst
```

The `--` immediately **before** the `.wasm` path ends **Wasmtime** option parsing so later `--from` / `--lua-filter` cannot be stolen. Do **not** place a second `--` between the wasm path and pandoc flags.

Suggested runner shape (scratch only):

```sh
cd /absolute/path/to/scratch
wasmtime run --dir=. --argv0=pandoc -- /absolute/path/to/dist/pandoc.wasm \
  input.docx -f docx -t json -o source.json
```

---

## 5. GHC / WASI for `make pandoc.wasm` — UNLOCKED

Upstream target (pandoc 3.11 `Makefile`):

```make
pandoc.wasm:
	-rm $@
	wasm32-wasi-cabal update
	wasm32-wasi-cabal build pandoc-cli
	# OPTIMIZE_WASM=1 (default): wasm-opt -Oz
	# OPTIMIZE_WASM=0: cp unoptimized
```

`cabal.project` `if arch(wasm32)`: `-http`, `pandoc-cli` `+lua -repl -server`, Lua C flags including `-wasm-enable-sjlj` and `-wasm-use-legacy-eh=false`, plus several `source-repository-package` git pins + `wasm/patches/*.patch`. **No `index-state`.** `cabal.project.freeze` is **not** in the 3.11 tag (404).

Native GHC used by pandoc CI / stack: **9.10** (`nightly.yml` `ghcup install ghc --set 9.10`, stack resolver **lts-24.51 = ghc-9.10.3**). `pandoc.cabal` `tested-with`: 9.6.7, 9.8.4, 9.10.3, 9.12.2. **No 9.14.**

The nightly **wasm** job that ran `nix develop --command make pandoc.wasm` is **commented out** (“never finishes”). We therefore **do not know** which `wasm32-wasi-ghc` flavour built `pandoc-3.11.wasm.zip`.

Current recommended install (ghc-wasm-meta, **moving default**):

```sh
# Default flavour is now 9.14 (autogen.json 2026-09-07).
# Pandoc 3.11 tested-with stops at 9.12.2 — try 9.12 first.
curl https://gitlab.haskell.org/haskell-wasm/ghc-wasm-meta/-/raw/master/bootstrap.sh \
  | FLAVOUR=9.12 sh
source ~/.ghc-wasm/env
wasm32-wasi-ghc --version
wasm32-wasi-cabal --version
wasm-opt --version
```

Nix alternative (pandoc 3.11 `flake.nix` input `ghc-wasm-meta`):

```sh
nix develop   # then: make pandoc.wasm
```

ghcup wasm channel (also UNLOCKED; ghcup is not on this host):

```sh
curl https://gitlab.haskell.org/haskell-wasm/ghc-wasm-meta/-/raw/master/bootstrap.sh \
  | SKIP_GHC=1 sh
source ~/.ghc-wasm/env
ghcup config add-release-channel \
  https://gitlab.haskell.org/haskell-wasm/ghc-wasm-meta/-/raw/master/ghcup-wasm-0.0.9.yaml
ghcup install ghc wasm32-wasi-9.12 -- $CONFIGURE_ARGS
```

ghc-wasm-meta README: use **cabal 3.14 or earlier** (fatal regression in 3.16). Current meta ships **cabal-install 3.14.2.0**. macOS arm64 bindists in today’s `autogen.json` are timestamped `20260731T193144` for flavours 9.10 / 9.12 / 9.14. **Patch-level GHC version is not in that JSON** — must be read from `wasm32-wasi-ghc --version` after install.

binaryen **today**: `version_132` (`binaryen-version_132-arm64-macos.tar.gz`). `make pandoc.wasm` calls `wasm-opt -Oz`. Record the actual `wasm-opt --version` after toolchain install; do not assume 132 built the GitHub zip.

index-state approach (required before any official rebuild):

```sh
# After the first successful wasm build, freeze and pin:
wasm32-wasi-cabal freeze
# Copy index-state: from cabal.project.freeze into a project overlay,
# e.g. index-state: 2026-08-29T00:00:00Z  (use the real stamp, not this example)
# Subsequent builds must NOT run an unbounded `cabal update`.
# Overlay Makefile: skip `wasm32-wasi-cabal update` once freeze is locked.
```

Do **not** treat `make pandoc.wasm` as reproducible until `index-state`, flavour, `wasm32-wasi-ghc --version`, `wasm-opt --version`, and the git `source-repository-package` tags are in `build-lock.json`.

---

## 6. EPUBCheck

| Field | Value |
| --- | --- |
| Version | **5.3.0** (latest production, EPUB 3.3) |
| Zip URL | <https://github.com/w3c/epubcheck/releases/download/v5.3.0/epubcheck-5.3.0.zip> |
| Zip SHA-256 | `6c07e68584b2e2ce2f89fe06e1246dfead3eb36b46b340e7d93524f29dcff6c5` |
| Inner jar | `epubcheck-5.3.0/epubcheck.jar` SHA-256 `f7f96617c929371821609b88c8484d6dc9f24fe916499863c46094c5fb778a65` |
| License | **BSD-3-Clause** (`pom.xml` “BSD 3-Clause License”; `LICENSE.txt` 3-clause text). W3C/DAISY/Adobe/IDPF copyrights. |
| Java | Bytecode target **1.8**. Host OpenJDK **23.0.2** runs it. |

Local run (jar currently only under `/tmp/xpandoc-dev00/`, not vendored):

```sh
java -jar /tmp/xpandoc-dev00/epubcheck-5.3.0/epubcheck.jar --version
java -jar /tmp/xpandoc-dev00/epubcheck-5.3.0/epubcheck.jar book.epub
```

EPUBCheck stays on the **host**. Never invoke Java from inside `pandoc.wasm`.

---

## 7. Node

Host: **v25.1.0** (nvm Current). Fine for local wrapper scripts (`pandoc-wasm-run` prototypes).

Do **not** pin `"engines": { "node": "25.x" }`. v25 is Current, not LTS.

| Channel | Version observed 2026-09-07 |
| --- | --- |
| Latest LTS (Krypton) | **v24.20.0** |
| Previous LTS (Jod) | v22.23.2 |
| Host | v25.1.0 |

Suggested `engines` when a package.json exists:

```json
"engines": { "node": ">=20 <25" }
```

CI should use **24 LTS**. Node is **not** the WASM gate; Wasmtime is. Node’s built-in WASI is not assumed compatible with this module.

---

## 8. Licenses to list

| Component | SPDX / license | Notes |
| --- | --- | --- |
| pandoc / `pandoc.wasm` | **GPL-2.0-or-later** | Zip ships `COPYING.md` (GPL-2) + `COPYRIGHT`. Corresponding source: tag 3.11 / Hackage `pandoc-3.11`. |
| pandoc-types (bundled in COPYRIGHT) | BSD-3-Clause | Separate from the GPL program. |
| Lua filters (project / hslua examples) | **MIT** or the filter’s own header; hslua stack is MIT-family | Do not relicense filters as GPL by default. Ship each filter’s notice. Embedded Lua runtime inside pandoc remains part of the GPL program. |
| Wasmtime | **Apache-2.0 WITH LLVM-exception** | CLI we execute; not merged into `pandoc.wasm`. |
| EPUBCheck | **BSD-3-Clause** | W3C/DAISY distribution. |
| ghc-wasm-meta / wasi-sdk / binaryen (when installed) | various (LLVM, Apache, MIT) | Record at install time. gmp flavour is LGPL-adjacent — meta documents a `native` flavour if that matters. |

`pandoc.wasm` is a **separate GPL program**. The host talks to it through WASI argv/files/stdio only.

---

## 9. UNLOCKED items that MUST block official release

Per DEV-00: do not ship a “locked” patched engine while these are blank.

1. **GHC wasm toolchain not installed** — no `wasm32-wasi-ghc --version`, no flavour pin (9.10 vs 9.12 vs 9.14).
2. **No cabal `index-state` / freeze** — upstream `make pandoc.wasm` runs `cabal update`.
3. **`wasm-opt` / binaryen version unknown** for both the GitHub 3.11 zip and any future project build.
4. **Cannot reproduce `pandoc-3.11.wasm.zip`** — nightly wasm CI is disabled; bindist hashes in ghc-wasm-meta move.
5. **No patched `dist/pandoc.wasm`** — official zip is the *unpatched* baseline only. Project patches, plugin hashes, profile hashes do not exist yet.
6. **EPUBCheck is not vendored into the repo** — version/URL/hash known; git does not contain the jar.
7. **`Features: -lua` vs working `--lua-filter`** must be re-verified on the first local `make pandoc.wasm` (`+lua` stanza).
8. **Native GHC/cabal/ghcup** absent — upstream Haskell test suite cannot run on this host yet (optional for WASM gate, required if we claim native parity).

Non-blocking (recorded, not a release gate by themselves): Node Current vs LTS; rustc unused; llvm@21 unused; PATH-shadowing `~/.local/bin/wasmtime` (scripts must use `/opt/homebrew/bin/wasmtime` or a hash check).

---

## 10. Suggested `build-lock.json` keys

Use these names in the real lock (see draft file). Values marked `null` stay **UNLOCKED**.

```text
schema
lockedAt
host.{os,arch,macos,ramGiB}

pandoc.{tag,commit,hackage}
pandocWasmOfficial.{assetName,zipUrl,zipSha256,wasmSha256,byteLength,featuresLine,luaFilterProbe,luaCliProbe,wasiModule}
pandocNative.{path,version,features,sha256}

wasmtime.{version,gitDescribe,brewPath,brewSha256,githubAsset,githubSha256,license}
wasi.{preview,importModule,dirFlag,cliOrder}

ghcWasm.{flavour,compilerVersion,bindistUrl,bindistHash}          # UNLOCKED
cabal.{installVersion,indexState,freezeSha256,allowUpdate}         # UNLOCKED
wasmOpt.{binaryenVersion,command,flags}                            # UNLOCKED
wasiSdk.{version}                                                  # UNLOCKED

depsDeclared.{texmath,pandocTypes,luaGitTag,citeproc,stackResolver,testedWithGhc}

epubcheck.{version,zipUrl,zipSha256,jarSha256,license,javaHost}
node.{hostVersion,enginesRange,ciLts}

parentVendorWasm.{version,path,sha256,wasmtime48}

licenses[]
blockers[]
```

---

## 11. Next commands (do not pretend they have been run)

```sh
# 1) GHC wasm (pick one flavour; record --version immediately)
curl https://gitlab.haskell.org/haskell-wasm/ghc-wasm-meta/-/raw/master/bootstrap.sh \
  | FLAVOUR=9.12 sh
source ~/.ghc-wasm/env
wasm32-wasi-ghc --version
wasm32-wasi-cabal --version
wasm-opt --version

# 2) Clean upstream worktree at the locked commit (separate clone, not this pass)
git clone --branch 3.11 --depth 1 https://github.com/jgm/pandoc.git
git -C pandoc rev-parse HEAD   # expect b913622e1ff87c69ab8b1a606577122e220925cd

# 3) Overlay index-state, then
make pandoc.wasm OPTIMIZE_WASM=0   # first probe
make pandoc.wasm                   # official opt path
shasum -a 256 pandoc.wasm

# 4) Compare guest --version / --lua-filter / wasmtime compile with /tmp/pandoc.wasm

# 5) Vendor EPUBCheck into the project tools dir (not done)
# 6) Prefer /opt/homebrew/bin/wasmtime in runner PATH (or hash-pin)
```
