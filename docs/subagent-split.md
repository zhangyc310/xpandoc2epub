# 脚手架产出说明

本目录树由 **仓库脚手架与诚实 stub** subagent 生成，对应 `DEV-SPLIT.md` 中的同一角色。

## 本 subagent 拥有的文件

- 仓库根：`.gitignore`、`README.md`、`package.json`
- `docs/ADR-001-baseline.md`（draft 占位）
- `docs/protocol-docx-style-source.md`
- `docs/support-matrix.md`
- `docs/exit-codes.md`
- `docs/subagent-split.md`（本文件）
- `filters/` 入口与 `lib/*` stub
- `profiles/`
- `packages/cli/`、`packages/wasm-runner/`、`packages/conversion-contract/`
- `scripts/build.mjs`、`runtime-probe.mjs`、`test.mjs`、`test-corpus.mjs`、`compare-engines.mjs`
- `patches/series`（空队列）与 `patches/README.md`
- `tests/` 目录骨架；`tests/catalog.json` 引用已有的 v2 catalog
- `dist/` 占位与 `dist/manifest.json`（`not-built`）
- `test-results/private/.gitignore`

## 明确不拥有、不得覆盖

| 路径 | 原因 |
| --- | --- |
| `pandoc_style_taskbook_v2.md` | 已有任务书 |
| `pandoc_style_test_catalog_v2.json` | 已有 140 条目录 |
| `docs/dev00-upstream-audit.md` | 上游审计 agent |
| `docs/dev00-toolchain.md` | 工具链锁定 agent |
| `docs/ooxml-rules.md` | OOXML 资料 agent |
| `upstream/`、`dist/pandoc.wasm` | 禁止克隆/下载 |

## 诚实性

脚手架不实现 Resolver、字体、颜色、相对字号、Reader 补丁或测试执行。主线在脚手架之后接入了官方 3.11 WASM 的未增强转换；140 条目录仍为 `not-run` / `not-evaluated`。
