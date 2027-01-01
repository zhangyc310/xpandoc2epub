# 许可证清单（DEV-00）

| 组件 | SPDX | 材料 |
| --- | --- | --- |
| Pandoc / `pandoc.wasm` | GPL-2.0-or-later | `licenses/pandoc-3.11/COPYING.md`、`COPYRIGHT` |
| 本仓库包装器、测试脚本、协议文档 | 与实现仓库相同；未另选许可证前视为项目源码 | `packages/`、`scripts/`、`filters/` |
| Wasmtime | Apache-2.0 WITH LLVM-exception | 上游发行，未 vendor 源码 |
| EPUBCheck 5.3.0 | BSD-3-Clause | 尚未 vendor；hash 见 `build-lock.json` |

官方 WASM 来自 <https://github.com/jgm/pandoc/releases/tag/3.11>。分发 `pandoc.wasm` 必须同时提供对应源码与 GPL 文本。

旧公式解析、WMF/EMF 渲染与新增 npm 依赖见 [legacy-math/README.md](legacy-math/README.md)，不能把 libemf2svg 的 GPL 代码按其 npm 包装器 MIT 标签统一归类。
