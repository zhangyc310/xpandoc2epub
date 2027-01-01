# 支持矩阵

截至 2026-09-09，以当前 `dist/manifest.json`、样式回归目录和 [旧公式专项报告](legacy-math-test-report.md) 为准。

| 能力 | 当前行为 | 验证边界 |
| --- | --- | --- |
| DOCX → HTML / EPUB / JSON | 锁定 Pandoc 3.11 WASM；默认运行公式资源处理 | 实际 WASM 转换 |
| 字体、颜色、字号、高亮 | `--preserve-*` 经 Reader 采集及现有 Lua 解析；不开时跳过样式过滤 | 既有 140 项目录回归；通用样式视觉项仍为 not-evaluated |
| 上下文与继承 | 复用既有 docDefaults、样式、basedOn、主题与常用表格文字规则 | 原有测试目录范围 |
| OMML、表格、脚注、图片 | 保留现有路径 | 结构回归；公式专项额外检查 OMML |
| OLE Equation Editor / MathType | 读取 Equation Native，支持 MTEF v3/v5 已实现的结构与字符 | 37 个公开样本：28 个 MathML、9 个明确拒绝结构转换 |
| WMF 携带 MTEF | MathType legacy comment / AppsMFCC v1 | 受控 DOCX、分块提取、真实 WASM |
| 分式、脚标、根号、运算符、矩阵、括号、重音、函数、多行 | 直接 `texmath Exp → MathML` | v3/v5 受控结构、公开样本字符检查、浏览器/Calibre 目检 |
| 旧公式预览 | WMFJS / libemf2svg 转自包含 SVG，失败则明确占位 | α、x、上标 2 的语义与位置，HTML/EPUB 打包 |
| 严格模式 | 公式降级或图片无法显示时退出 5，保留诊断，不替换已有输出 | 真实失败路径 |
| 索引、目录、交叉引用、书签与域（C10） | 默认 `--field-page-mode=reflow`：隐藏 TOC `\z` 页码与前导符、INDEX 重构为 `[1], [2]` 可点击 `#docx-xe-N` 链接、`REF`/`PAGEREF` `#467886`+下划线跳转、保留用户空书签、支持 `docProps`/`docVars` 脏域兜底及 OPF 元数据写入；可选 `preserve` 保留原稿页码。详见 [域与引用展示规范](docx-fields-and-references.md) | `C10-域与引用.docx` 双端视觉对照、31/31 内部链接闭环核验、Lua 探针 20/20 |
| 输入保护 | 只读源 DOCX；ZIP/CFB/MTEF/渲染预算及异常检查 | 源哈希一致、截断、循环链、未知版本等 |

特殊 MTCode、字体位置、前置上下标、带线矩阵与部分特殊模板不做猜测；有可靠预览时降级为图，否则占位。详细支持范围、规范化行为和限制见 [旧公式说明](legacy-math.md)。

以下不在本期范围：任意 MathType 字体度量复刻、公式编辑器、DOCX 回写、旧 `.doc`、完整 SmartArt/图表渲染、网站接入与发布。PATH 上原生 Pandoc 不能替代 WASM 验收。
