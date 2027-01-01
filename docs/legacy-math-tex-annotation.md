# MTEF LaTeX 注释验收

本次在已有 OLE/WMF → MTEF → MathML 管线中增加 LaTeX 注释。两种输出共用解析后的 texmath 表达树；显示 MathML 放在 `semantics` 首个子元素，LaTeX 放在唯一的 `<annotation encoding="application/x-tex">` 中。原生 OMML、预览和失败分支保持原行为。

引擎 SHA-256：`7c2ce7775c00487892b3abc334320c14b5f9cda45c4cf83ca3060cf9779ad094`。

## 已核对结果

- 结构样本：26 条旧公式带注释，1 条原生 OMML 注释保留。
- 复杂样本：15 条旧公式带注释，包括前置标、相向箭头、删除线和矩阵分隔线。
- 公开样本：37 条旧公式带注释。
- 异常样本：9 条预览、2 条失败；非法扩展样本：5 条失败。均未生成虚假注释。
- 78 条旧公式逐条解析 XML、核对注释编码、唯一性、文本内容和 HTML/EPUB 一致性。与旧引擎结果比较，移除新增 `semantics` 包装和注释后，78 条显示 MathML 完全一致；原生 OMML 也一致。
- 核心公式测试 32 项通过；结构、复杂、公开、异常四组实际 EPUB 均通过 EPUBCheck 5.3.0。
- 从 Pandoc 3.11 基线重放 7 个补丁，14 个涉及文件与当前源码完全相同；texmath 原包应用补丁后的 3755 个文件与锁定源码归档一致。
- 使用 GHC-WASI 9.12.4.20260731、Cabal 3.14.2.0、Binaryen 132 构建，重复构建得到相同优化及未优化字节。完整源码与构建输入见 `dist/source-build-manifest.json`。

- 网站 `npm test` 73 项通过：44 项核心、8 项增强、10 项旧公式、3 项预览 Worker、8 项 WebMCP 契约；`npm run typecheck` 通过。网站实际生成的四组公式 EPUB 也全部通过 EPUBCheck，HTML 与 EPUB 注释逐条一致。WebMCP 这里是本地契约测试，不是线上浏览器发现与调用。
- 完整 WASM 回归及修复后复测合计 139 项通过；`PERF-06` 因性能基线绑定旧引擎哈希而未运行。全量首轮中新增补丁邮件头与补丁白名单的两项问题已修复，`UP-01` 和 `UP-03` 复测通过。
- 79 条 LaTeX 片段用 Tectonic 0.17.0 / XeTeX 独立编译成功；最终无未知命令或缺字。采用说明文档列出的宏包和 Unicode 数学字体。两条较长公开公式在汇总测试的默认纸张上出现宽度警告；该汇总 PDF 仅作编译证据，不作为逐像素视觉验收。
- 调试记录、编译片段、汇总 PDF 和日志保存在网站 `test-output/tex-annotation/`，不进入发布包。

## 使用与范围

从注释节点读取 `textContent` 即为 LaTeX 数学片段；不含数学模式定界符。它是从 MTEF 结构重新生成的 LaTeX，不是 MathType 原始源码的逐字恢复。复杂公式需要相应宏包，见 [LaTeX 注释说明](legacy-math.md#latex-注释)。

以上记录为发布前的本地验收：当时仅构建并同步核心与网站，尚未提交、推送或发布。各线上目标须独立发布及验收；本地 EPUBCheck 不代表浏览器下载文件已经检查。父级脑图仓库未修改。
