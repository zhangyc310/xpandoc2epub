# DOCX「域与引用」→ 流式 EPUB 展示规范与模式切换指南

> **适用范围**：`xpandoc`（Pandoc 3.13 + 补丁 `0016-docx-fields-and-refs.patch` + `filters/lib/fields.lua` + `filters/lib/para.lua` + `packages/cli/pipeline.mjs`）。
> **相关总控报告**：[C10-域与引用-总控报告.md](file:///Users/zhangyingchun/wp_themes/a20250102/mindmap53-mammoth-zcode/xpandoc/docs/docx%20%E5%B1%9E%E6%80%A7/C10-%E5%9F%9F%E4%B8%8E%E5%BC%95%E7%94%A8-%E6%80%BB%E6%8E%A7%E6%8A%A5%E5%91%8A.md)。

---

## 1. 核心设计原则与模式切换开关

Word 文档的“域与引用”强依赖固定纸张分页（如页码、前导符页码索引），而 EPUB3 是按阅读器视口和用户字号动态重排的**流式电子书**。`xpandoc` 采用**语义化双模架构（默认流式去页码，支持切换保留原稿页码版式）**：

- **默认模式：`--field-page-mode=reflow`（流式电子书规范，推荐）**
  - 省略 `--field-page-mode` 时自动启用；亦可在自定义 Profile YAML 中通过 `fields.pageMode: reflow` 指定。
  - **核心行为**：遵循 Word `\z` / `w:webHidden` 规范隐藏正文目录的纸面页码与前导符；将索引（`INDEX`）的不可点击纸面页码重构为直达各 `XE` 位置的可点击序号链接 `[1], [2]`；突出交互式交叉引用与未合并模板占位符语义。
- **兼容模式：`--field-page-mode=preserve`（原稿页码对照版式）**
  - 当需要对照纸质排版或还原双端视觉版面时传入 `--field-page-mode=preserve`。
  - **核心行为**：保留正文目录的点状前导符与右对齐原稿页码（修复 `<a>` 内嵌制表符）；保留索引右侧原稿页码文本并将每个页码数字升级为指向对应 `XE` 锚点的真实超链接；移除 `MERGEFIELD` 与 `PAGE`/`NUMPAGES` 的流式辅助装饰。

```bash
# 默认流式去页码模式（reflow）
node packages/cli/pandoc-plus.mjs --profile=epub input.docx -o out.epub

# 保留原稿页码与前导符模式（preserve）
node packages/cli/pandoc-plus.mjs --profile=epub --field-page-mode=preserve input.docx -o out-preserve.epub
```

---

## 2. 各类型域与引用的 EPUB 展示规范

| 域 / 引用类型 | 默认模式（`reflow`）展示方式 | 切换模式（`preserve`）展示方式 | 底层实现与通用机制 |
| --- | --- | --- | --- |
| **正文目录（`TOC` + `PAGEREF` + `\z`）** | 隐藏带 `\z` 或 `w:webHidden` 的点状前导符与纸面页码，保留多级缩进（`TOC1`–`TOC3`）与跨章可点击超链接，同时生成标准 `nav.xhtml` | 保留多级缩进、点状前导符与右对齐原稿页码，整行渲染为可点击 `<a class="docx-toc-leader-link">` 弹性行 | Reader 采集 `TocField` 与 `isWebHidden`；`para.lua` 穿透 `Link` 拆分 `docx-tab` 并防止 HTML5 嵌套 `<a>` |
| **索引（`XE` + `INDEX`）** | 保留拼音排序、一级/二级缩进（`index 1`/`index 2`）与点状前导符，右侧重构为可点击 `[1], [2]` 链接直达全文对应 `XE` 锚点 | 保留点状前导符与右侧原稿页码（如 `2, 6`），并将每个页码数字分别绑定超链接跳往对应第 `k` 处 `XE` 锚点 | `fields.lua` 为全文所有 `indexref` 分配唯一 `#docx-xe-N` 并按 `一级:二级` 键精确映射 |
| **交叉引用（`REF` / `PAGEREF`）** | 使用主题超链接色（`#467886`，优先取 `theme1.xml` `hlink`）+ 下划线，全量可点击；`PAGEREF` 保持自然句意文字（不改写/重复“第…页”），附加 `title` 说明原稿页码来源 | 同左，使用统一 `#467886` + 下划线可点击跳转（即使原域未加 `\h` 开关亦自动升级为可点击链接） | Reader 保留 `docx-field-ref` / `docx-field-pageref` 与目标锚点；EPUB Writer 自动重映射为跨章相对路径 |
| **超链接与书签（含空书签）** | 保留全部外部链接（含 `w:tooltip` 与 `HYPERLINK` 域）、内部链接及**所有用户命名书签（含空插入点书签）**，自动剪除未引用的 Word 内部 `_` 前缀书签 | 同左 | `Docx.hs` `removeOrphanAnchors''` 在开启 `docx_style_data` 时保留全部非 `_` 开头命名锚点 |
| **题注与图/表编号（`STYLEREF` + `SEQ`）** | 保留完整章节编号文本（如 `图 1-1`、`表 2-1`–`表 2-3`）与 `<figure>`/`<caption>` 宿主居中对齐 | 同左 | `docx-style.lua` 读取 `<figure>` 内图片宿主段落 `jc` 并挂载 `.docx-fig-center` / `.docx-fig-right` |
| **日期、页码快照、属性与文档变量** | 忠实展示缓存快照值；`PAGE`/`NUMPAGES`/`SECTIONPAGES` 附加 `.docx-field-print-snapshot` 浅灰虚底纹提示；**脏域缺缓存时**自动回退读取 `docProps/core.xml`、`settings.xml` `docVars` 与输入文件名；同步将标题/作者/主题/关键词写入 EPUB `content.opf` | 展示纯文本快照值（不加虚底纹提示），保留脏域兜底求值与 OPF 元数据映射 | `StyleData.hs` 采集 `doc-props` 与 `settings.docVars`；`fields.lua` 执行脏域求值与元数据注入 |
| **计算域（`=`）与嵌套 `IF` 域** | 忠实展示计算结果与条件分支结果，`title` 保留原域指令；严格屏蔽外层 `IF` 指令阶段内嵌子域的内部缓存，绝不泄露中间值 | 同左 | `Parse.hs` 清理 `FldCharFieldInfo` / `FldCharOpen` 阶段闭合的嵌套子域 |
| **邮件合并域（`MERGEFIELD`）** | 未连接数据源的占位符（如 `«收件人»`）渲染为带 `.docx-field-mergefield` 浅底虚线框胶囊，并附 `title` 说明域名与格式开关；外层 `IF` 结果保持正常正文样式 | 渲染为纯文本（不加胶囊边框），与 Word 纸面视觉保持一致 | `Fields.hs` 识别 `MERGEFIELD`；`fields.lua` 按模式切换装饰类 |

---

## 3. 后续开发与测试提示

1. **流式默认值优先**：除非用户明确要求复刻纸面目录/索引页码，否则 EPUB 发布管线默认遵循 `reflow` 规范，避免在可重排阅读器中出现失效页码误导读者。
2. **HTML5 合规约束**：Word 目录常在 `<w:hyperlink>` 内嵌套 `PAGEREF` 超链接，`fields.lua` 与 `para.lua` 已保证将内层 `<a>` 解包为普通文本或拆分为点前导符弹性行，严禁产出嵌套 `<a>` 标签。
3. **扩展性**：后续如需新增对其他 Word 域（如 `EQ`、`TC`、`REF` 开关格式化重算）的支持，可在 `Fields.hs` 复用 `GenericField` 通道并在 `filters/lib/fields.lua` 扩展对应处理器，无需修改协议外壳。
