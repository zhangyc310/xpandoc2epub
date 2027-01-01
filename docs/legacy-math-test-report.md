# 旧二进制公式缺口补齐验收报告

日期：2026-09-09。范围：xpandoc 本地内核、CLI、演示页与 DOCX → HTML/JSON/EPUB。没有 Git 提交、推送、网站接入或线上发布。脑图代码仅做只读兼容性检查。

## 当前结果

第一阶段拒绝的 9 个公开样本现已全部结构转换，公开语料合计 **37/37**；均由 MTEF 解码生成 MathML，不把图片兜底计为解析成功。新增 15 个受控公式检查具体层次、槽位、方向和矩阵边线；5 个非法变体仍整条拒绝。专项 28 组、相关回归 38 项通过，4 本 EPUB 通过 EPUBCheck 5.3.0，均为 0 fatal / error / warning。

37/37 是这批有来源语料的结果，不代表全部旧 MathType 文件均已支持。浏览器和 Calibre 检查代表显示；脑图摘录尚存在明确接入缺口，见下文。

## 原 9 个拒绝样本的修复

| 样本 | 补齐内容与核对 |
| --- | --- |
| `mathtype3/frac.bin`、`matrix_2x1.bin` | 按 fnSPACE 字体解释旧 EBxx 空白；同时覆盖仍使用旧字体编码的 v5，避免把空白误写成箭头 |
| `mathtype5/arrows.bin`、`equation5.bin` | 相向双箭头与鱼叉箭头、等长/上长/下长、上下标签；逐一核对 27 个公开箭头模板 |
| `mathtype5/embellishments.bin` | 左反撇、横向删除线，以及后续修饰记录；保留语义和可显示笔画 |
| `mathtype5/equation13.bin` | 前置标绑定后面的底数；核对 c/f/m/o 四处底数和左右上下标槽位 |
| `mathtype5/mathtype5_frac_sub.bin` | 合法空底数的下标与内部 S₀，保留空 mrow；另修复其中 v5 旧空格字体 |
| `mathtype5/matrix-border.bin`、`matrix-border2.bin` | 逐条解码实线/虚线/点线、内部分隔线与四侧外框；全部单元格边线对照独立 XML |

语料来自 jure/mathtype commit `80413caa2b57d957a3c4ec20c2a681606a937c92`，保留 MIT 许可证、二进制与上游预期解析 XML：[来源清单](../tests/fixtures/legacy-math/public/manifest.json)、[逐项结果](../tests/results/legacy-math/public-samples.json)。成功项逐一检查版本与可见字符，以上复杂结构另有精确断言；未对所有公开公式逐像素证明与原 MathType 等价。

## 表达与显示

保持 `CFB/WMF → MTEF → texmath Exp → MathML`，不经 TeX 往返，不修改 pandoc-types。锁定 texmath 0.13.2.2，以窄补丁加入多组左右标、矩阵边线、成对箭头、横向删除线；只有旧公式读取器产生这些表达并立即写成 MathML，原 OMML 路径保留。

前置标用 `mmultiscripts` / `mprescripts` / `none`。内部表达按离底数从近到远存储，MathML 输出按从左到右排序。EPUB 目检曾发现多组前置标顺序假设错误，已修正 writer 与测试预期，并以浏览器元素实际横坐标确认 a/c/x 和 b/d/x 的次序。依据：[W3C MathML 前后置标](https://www.w3.org/TR/MathML/chapter3-d.html#presm.mmultiscripts)。

浏览器当前字体不按 `minsize` 区分箭头长短，因此保留相向 MathML 结构，用局部 CSS 排布上下两支并缩放相对长度。矩阵单元格的 CSS 保留每条边线；删除线同时带 `menclose` 语义与 CSS 笔画。这些是当前浏览器/阅读器的兼容输出，不是旧字体度量的像素级复刻，也不意味着去除 CSS 后仍能等价显示。

## 验证证据

- [专项报告](../tests/results/legacy-math/test-report.json)：28 组，覆盖原 26 次旧公式引用、1 个原 OMML、两类 WMF 内嵌记录、样式开关、诊断附件、严格模式、损坏数据、公开语料和新增结构。
- [相关回归](../tests/results/legacy-math/phase2-regression-report.json)：REG-01～16、WASM-01～14、UP-01～08，共 38 passed / 0 failed / 0 not-run；[运行日志](../tests/results/legacy-math/phase2-regression.log)。包括原 OMML 分式/矩阵/积分、Lua、原生与 WASM、优化与未优化对照、补丁重放。
- 兜底继续为 11 个异常对象中的 9 个可显示 SVG 和 2 个明确占位；WMF/EMF 的 α、x、上标 2 均检查内容与位置，原始 OLE/WMF/EMF 仅留诊断，不进入阅读资源。
- 普通 HTML 与样式保留 JSON 的旧公式 MathML 逐字节一致；每次转换前后源 DOCX SHA-256 不变。
- EPUBCheck：[基础结构](../tests/results/legacy-math/structures-epub-styled/epubcheck.txt)、[兜底](../tests/results/legacy-math/fallbacks-epub-styled/epubcheck.txt)、[新增结构](../tests/results/legacy-math/extensions-epub-styled/epubcheck.txt)、[37 个公开样本](../tests/results/legacy-math/public-samples-epub-styled/epubcheck.txt)，四本均无错误或警告。

首次并发冷启动出现一次运行时超时（[保留日志](../tests/results/legacy-math/phase2-cold-start-attempt.log)）；清理本轮超时进程、完成引擎初始化后重新运行，38 项全部通过。另一次启动使用了本机默认 Node 20.10，因原有 `node:zlib` 的 `crc32` 接口缺失而未进入测试；最终全部验证使用 Node 24.3.0。

本轮重跑 38 项相关回归；第一阶段的 140 项全量结果属于旧引擎 `b04d9194…`，详见 [历史报告](legacy-math-phase1-test-report.md)。本轮没有重采性能基线，不把历史全量或性能结论转移到当前引擎。

## 构建与复现

| 项目 | 当前结果 |
| --- | --- |
| Pandoc 基线 / 工作区 HEAD | 3.11 / `61661376fe2cbe70247d40245ee743682419c53b` 加未提交修改 |
| GHC-WASI / Cabal / Binaryen | 9.12.4.20260731 / 3.14.2.0 / 132 |
| Node / Wasmtime | 24.3.0 / 48.0.1 |
| 优化 WASM SHA-256 | `487fba54af339caf1346072a8b10b096e6b729358aa590cf2f0b725e25df4b40` |
| 未优化 WASM SHA-256 | `49e7e08fa2f131caa4ca09af7b38d5ad7499c1a243ca25e7d0d503339f63b80b` |
| 字节数 | 58915648 |
| 重建 | 相同锁定输入、独立输出目录离线重建；优化与未优化产物字节相同 |
| 源码与输入 | 2848 个源文件、6 张 Pandoc 补丁、9 个构建输入核对；texmath 原包加补丁与修补归档 3755 文件一致 |
| 原有修改 | `upstream/cabal.project` 与本轮开始前逐字节相同 |

[构建证据](../tests/results/legacy-math/phase2-build-verification.json)、[源码逐文件清单](../dist/source-build-manifest.json)、[复现说明](../build-support/legacy-math/README.md)。原有六个 WASI 兼容依赖归档不变，新增 texmath 原包、窄补丁、修补归档与 GPL 许可证。构建仍有原 Lua 符号签名警告；实际 Lua 回归通过，不声称零警告构建。EMF 第三方发行 WASM 已锁定字节，未完成从其上游确定源码修订的字节复现。

## 可查看的显示结果

本机演示页实际上传生成 DOCX 并转换，Calibre 打开实际输出 EPUB。新截图与浏览器几何记录对应当前产物。

- [浏览器前后置标](../tests/results/legacy-math/browser-extensions-scripts.png)、[箭头和矩阵](../tests/results/legacy-math/browser-extensions-arrows-matrix.png)、[位置与宽度记录](../tests/results/legacy-math/browser-extensions-geometry.json)
- [Calibre 前后置标](../tests/results/legacy-math/calibre-extensions-scripts.jpg)、[箭头和矩阵](../tests/results/legacy-math/calibre-extensions-arrows-matrix.jpg)
- [新增结构 HTML](../tests/results/legacy-math/extensions-html-plain/output.html)、[新增结构 EPUB](../tests/results/legacy-math/extensions-epub-styled/output.epub)、[公开样本 EPUB](../tests/results/legacy-math/public-samples-epub-styled/output.epub)

只对本机浏览器与 Calibre 的代表情况目检；其他浏览器、其他 EPUB 阅读器、用户自有历史文档仍需实际样本验证。

## 摘录到脑图的当前边界

只读检查了父项目当前代码，没有修改或接入：

1. `../js/reader/epub-frame.mjs:670` 仅对 `sourceFormat === "markdown"` 启用公式原子选区和结构化摘录。DOCX 转 EPUB / 普通 EPUB 仍走 `range.toString()` 文本路径，不能完整传递分式、上下标或图片。
2. `../js/core/formulas.js:9` 与 `:72` 的 MathML 白名单不接受 `menclose` 和 `style`；直接传入带这些结构的公式会整式源码回退，而不是正常公式。
3. 直接调用现有脑图 `MM.Formulas.render`：新增 15 个公式中 7 个 ready、8 个 unsupported；37 个公开公式中 24 个 ready、13 个 unsupported。此为渲染器级兼容检查，**不是已完成摘录、保存、重开和导出的端到端验收**。明细见 [兼容性记录](../tests/results/legacy-math/mindmap-renderer-compatibility.json)。

旧 EBxx 已在转换时依据字体记录转成标准空白，脑图无需再次解码。其余问题需要继续接通完整 MathML/图片的摘录，给确定的样式和值增加受限校验或转成受控显示规则，补足删除线元素，并验证脑图保存/重开/编辑/图片导出。不能直接放开任意 CSS，也不能删掉样式后声称公式保持不变。
