# ADR-001：上游与工具链基线

- 状态：**Accepted（未打补丁的官方 WASM 运行基线）**
- 日期：2026-09-07
- 任务：DEV-00 / DEV-01
- 尚未接受：从源码重建带 `docx_style_data` 的 `pandoc.wasm`

## 决定

1. 上游锁定 Pandoc **3.11** 轻量 tag，完整 commit  
   `b913622e1ff87c69ab8b1a606577122e220925cd`。
2. 本地 WASI 运行时锁定 **Wasmtime 48.0.1**。脚本优先  
   `/opt/homebrew/opt/wasmtime/bin/wasmtime`，可用 `PANDOC_PLUS_WASMTIME` 覆盖。不得用 PATH 上的 `pandoc` 冒充 WASM。
3. M0 执行引擎是 GitHub 官方资产 `pandoc-3.11.wasm.zip` 解压后的  
   `pandoc.wasm`，SHA-256  
   `44829227ac8f74fb57387d12ac7e347e89fa851510e089263d27f5af2e266332`。  
   写入 `dist/pandoc.wasm`（gitignore）与 `dist/manifest.json`（入库）。
4. 该官方 WASM **没有** `docx_style_data`。请求 `--preserve-*` 必须失败（退出码 3）。增强关闭时允许走官方 Reader/Writer。
5. `--lua-filter` 在该 WASM 上可用；`pandoc lua` 子命令不可用。`--version` 的 `Features: -lua` 只表示 CLI 子命令，不表示 Filter 缺失。
6. 父仓库 `vendor/pandoc-wasm` 的 3.10 二进制与 Wasmtime 48 不兼容（legacy EH），**禁止**当作 3.11 基线。
7. GHC/WASI、cabal `index-state`、wasm-opt 版本 **UNLOCKED**。没有它们就不能宣称“从上游 `make pandoc.wasm` 复现”或发布带补丁的引擎。

## 后果

- 可以在本机用同一份官方 `pandoc.wasm` 做 DOCX→JSON/HTML/EPUB 与 Lua 探针。
- 原生 `cabal build pandoc-cli`（GHC 9.10.3）已能编译带 `docx_style_data` 的采集补丁；L1 可用该二进制，报告必须写 `native-patched`。
- 不能把官方 ZIP 或原生结果当成已打补丁的 WASM 发布物。
- 不能自动刷新金样来掩盖上游差异。

证据：`build-lock.json`、`docs/dev00-upstream-audit.md`、`docs/dev00-toolchain.md`、`patches/`。
