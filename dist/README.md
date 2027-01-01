# dist/

本目录包含当前本地交付的 `pandoc.wasm`、`manifest.json` 与 `source-build-manifest.json`。未作 Git 提交或发布。

当前门禁是打过补丁、再经 `wasm-opt -Oz --disable-compact-imports` 的 Pandoc 3.11 WASM。SHA-256 以 `manifest.json` 为准。

- `pandoc-unopt.wasm`：同源未优化对照（WASM-09）。
- `pandoc-official-3.11.wasm`：官方未打补丁 zip，给 CAP-05 / UP-06。
- Runner 只认显式 `--wasm` 或本目录 manifest，**绝不**用 PATH 上的 `pandoc` 回退。
- 不要把 macOS Mach-O 的原生 `pandoc` 复制到这里冒充 wasm。
- `source-build-manifest.json`：当前工作区源码、补丁、构建输入、工具链与产物哈希；本次代码未提交，不可仅凭旧 patchedCommit 重建。
- `*.wasm` gitignore。
