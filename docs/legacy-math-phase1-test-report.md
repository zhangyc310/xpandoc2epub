# 旧二进制公式第一阶段验收报告（历史记录）

此页保留第一阶段的历史统计。当前范围与产物以 [最新验收报告](legacy-math-test-report.md) 为准，输出目录会随当前构建刷新；原专项结果另存为 `phase1-test-report.json`。

日期：2026-09-09。范围：当前 xpandoc 本地源码、CLI、`web-demo/`、DOCX → HTML/JSON/EPUB。没有 Git 提交、推送、网站接入或线上发布。

## 结论

已完成独立 Haskell 解析器、Pandoc Reader 接入、MathML 数据传递、WMF/EMF → SVG、普通/样式保留管线、诊断与严格模式，并构建交付 WASM。

专项 17 组检查全部通过；原有 140 项回归在更新三项旧约束并重采新引擎性能基线后全部通过。公开样本 37 个，28 个成功结构转换，9 个按明确原因拒绝；这 9 个不计为成功解析。浏览器与 Calibre 对代表公式完成目检，不能外推为所有旧 MathType 文档和所有 EPUB 阅读器均正确。

## 构建证据

| 项 | 结果 |
| --- | --- |
| Pandoc 基线 | 3.11 / `b913622e1ff87c69ab8b1a606577122e220925cd` |
| 源码状态 | 已有 `61661376fe2cbe70247d40245ee743682419c53b` 加本次未提交修改 |
| GHC-WASI / Cabal / Binaryen | `9.12.4.20260731` / `3.14.2.0` / `132` |
| Node / Wasmtime / EPUBCheck | `24.3.0` / `48.0.1` / `5.3.0` |
| 优化 WASM SHA-256 | `b04d9194137f04b0f586cfb1bc23377ce65b509594c6450b7d785350044309d1` |
| 未优化 WASM SHA-256 | `241b315f5a62df3216d61a833cace2c866e66cf1368e24dd5e0d616e718bef9b` |
| 字节复现 | 独立临时输出目录离线重建，优化 WASM 哈希完全相同 |
| 源码核对 | 2848 个源文件、6 个补丁与构建输入哈希全部匹配 |
| 已有修改 | `upstream/cabal.project` 与本次开始前逐字节相同；原有补丁和工作树未覆盖 |

[构建核对记录](../tests/results/legacy-math/build-verification.json)、[源码清单](../dist/source-build-manifest.json)、[补丁重放核对](../tests/results/legacy-math/patch-replay.json)。六张补丁在干净 3.11 快照顺序重放，新增模块与受影响 Reader 文件等于当前源码。构建仍出现原有 Lua 符号签名警告；实际 WASM/Lua 回归通过，未把警告隐藏或称作零警告构建。

## 专项检查

[机器可读报告](../tests/results/legacy-math/test-report.json)。

| 检查 | 结果 |
| --- | --- |
| v3/v5 基础结构 | 分式、上下标、完整数字底数、根号、求和/积分、矩阵、括号、重音、函数、多行均检查 MathML 内容与层次 |
| DOCX 位置 | 26 次旧公式引用全部成功，覆盖行内/独立、表格、脚注、混排与同对象重复引用；引用标识不重复 |
| WMF 嵌入 | legacy comment 与 AppsMFCC 分块产生相同 MathML |
| OMML | 仍为原 `Math` 节点；HTML 共 27 个 MathML（26 旧公式 + 1 OMML） |
| 样式开关 | 普通 HTML 与样式保留 JSON 的新公式 MathML 完全一致，未用 TeX 重新生成 |
| 损坏输入 | 未知版本、未知字符、截断、空公式、130 层嵌套、循环 CFB 链、错误 Equation Native 长度、缺失关系、损坏预览、无预览均受控处理 |
| 兜底 | 11 个异常对象：9 个使用可显示预览，2 个明确占位；原始附件和错误位置保留 |
| SVG 内容 | WMF/EMF 均包含 α、x、2；2 的字号更小且位置高于 x，非仅检查图片存在 |
| HTML 资源 | 输出只包含显示资源，原 OLE 不混入显示目录 |
| 演示页 | 9 张 SVG 均内嵌，临时作业清理后浏览器 naturalWidth 非零 |
| EPUB | MathML/SVG 正确登记；没有 OLE、WMF、EMF 阅读资源；重复预览只打包两个不同 SVG |
| 严格模式 | 退出 5，不生成输出，诊断与原始附件保留 |
| 源文件 | 每次转换前后 DOCX SHA-256 不变 |

两个 EPUB 均通过 EPUBCheck 5.3.0：0 fatal、0 error、0 warning。日志：[结构公式](../tests/results/legacy-math/structures-epub-styled/epubcheck.txt)、[图片兜底](../tests/results/legacy-math/fallbacks-epub-styled/epubcheck.txt)。

## 公开样本结果

来源为 jure/mathtype commit `80413caa2b57d957a3c4ec20c2a681606a937c92` 的 MIT 语料，保留二进制和上游预期解析 XML。逐文件来源、版本、哈希在 [语料清单](../tests/fixtures/legacy-math/public/manifest.json)。没有把构造数据冒充真实样本。

v3 共 11 个：9 个转换，2 个未映射私有字符；v5 共 26 个：19 个转换，7 个明确拒绝。

| 拒绝的公开样本 | 原因 |
| --- | --- |
| `mathtype3/frac.bin`、`matrix_2x1.bin` | 私有字符未可靠映射 |
| `mathtype5/arrows.bin`、`equation13.bin`、`equation5.bin` | 特殊模板或变体不支持 |
| `mathtype5/embellishments.bin` | 部分重音记录不支持 |
| `mathtype5/mathtype5_frac_sub.bin` | 模板槽位不满足结构约束 |
| `mathtype5/matrix-border.bin`、`matrix-border2.bin` | 矩阵分隔线布局不支持 |

成功样本核对版本、结构转换状态和上游预期 XML 中的可见字符保留。完整数学层次断言主要由独立编写的受控 v3/v5 样本覆盖；未对每个公开复杂公式做逐项人工等价证明。裸 OLE 拒绝项无预览，会保留诊断占位，详见 [逐项结果](../tests/results/legacy-math/public-samples.json)。

## 回归与性能

首轮 140 项中 136 passed、3 failed、1 not-run。3 个失败是旧检查仍禁止计划批准的 jsdom、补丁重放需要邮件补丁头、补丁白名单缺少 0006，修正后定向复测全部通过。PERF-06 因 WASM 哈希已改变未执行，保留旧基线文件后重采并复测通过。

[聚合结果](../tests/results/legacy-math/regression-summary.json) 保留原始尝试及最终状态；[首轮日志](../tests/results/legacy-math/regression-tests.log)、[三项复测](../tests/results/legacy-math/regression-recheck.log)、[性能复测](../tests/results/legacy-math/performance-recheck.log) 可复核。最终 140 passed、0 failed、0 not-run；不是一轮运行即全部通过。

新性能基线 S/M/L 各 5 次，中位数 1342 / 2003 / 1376 ms，峰值 RSS 约 1.36 / 1.36 / 1.37 GB。基线用于相同引擎后续变更比较，本次重采通过不代表性能优于旧引擎。旧基线保存在 `tests/performance/baseline-before-legacy-math.json`。

## 视觉验收与可打开的产物

本机浏览器通过真实演示页上传生成的 DOCX，检查结构化公式及兜底图片；Calibre 打开实际导出的 EPUB。截图保留在 `tests/results/legacy-math/`。

- [浏览器结构公式截图](../tests/results/legacy-math/browser-structures.png)
- [浏览器兜底截图](../tests/results/legacy-math/browser-fallbacks.png)
- [Calibre 结构公式截图](../tests/results/legacy-math/calibre-structures.png)
- [Calibre WMF 兜底截图](../tests/results/legacy-math/calibre-fallbacks-wmf.png)
- [Calibre EMF 兜底与失败占位截图](../tests/results/legacy-math/calibre-fallbacks-emf.png)
- [结构公式 HTML](../tests/results/legacy-math/structures-html-plain/output.html)
- [结构公式 EPUB](../tests/results/legacy-math/structures-epub-styled/output.epub)
- [内嵌兜底 HTML](../tests/results/legacy-math/fallbacks-preview.html)
- [兜底 EPUB](../tests/results/legacy-math/fallbacks-epub-styled/output.epub)

不承诺还原所有旧字体度量；尚未覆盖其他浏览器、其他 EPUB 阅读器与用户自有历史文档。EMF 的已发布第三方 WASM 使用固定字节，未完成其上游未固定修订的源码复现，详见 [依赖来源说明](../build-support/legacy-math/README.md)。
