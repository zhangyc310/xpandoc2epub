# 补丁队列（DEV-02 / DEV-03）

生产流程只有一种：在**干净**的上游工作树上按 `series` 重放。禁止先 rebase 已带补丁的分支，再重复 `git apply`。

基线：Pandoc **3.13**，commit `30b135468435dc4fbccfc2694508fa8e3e9ddc33`。

## 队列

| 文件 | 内容 |
| --- | --- |
| `0001-docx-style-extension.patch` | `Ext_docx_style_data`：ADT + `getAll "docx"` 白名单。默认关闭。不是 `CustomExtension`。 |
| `0002-docx-source-capture.patch` | `StyleData` 模块、`RunStyle` 源字段、run 包装、文档级 Meta、主题关系定位。 |
| `0003-docx-source-tests.patch` | Haskell 测试：内存里拼 DOCX，覆盖开关、直连 rPr、继承-only、rid、CAP-14。 |
| `0004-docx-prefix-independent-namespaces.patch` | OOXML 按 URI 匹配，不依赖线上 `w:`/`m:` 前缀（CAP-07）。 |
| `0005-docx-pstyle-missing-parent.patch` | basedOn 缺失时仍把 `w:pStyle` 写进 context（ST-10）。 |
| `0006-docx-legacy-math.patch` | 独立 CFB/WMF/MTEF 模块；DOCX OLE/WMF 关系解析、原始附件与来源诊断；texmath Exp 直接输出 MathML。 |
| `0007-docx-legacy-math-tex-annotation.patch` | 保留 MTEF 生成的 `application/x-tex` LaTeX 注释。 |
| `0008-docx-char-formatting.patch` | 扩展 `docx_style_data` 采集 `vanish`、`bold`/`italic`（含样式继承）、`caps`、`dstrike`、`u` 线型与颜色、`position`、`spacing`、`w`、`em`、`bdr`、`shadow`/`outline`/`imprint`/`emboss` 及段落样式 `pBdr/bottom`。 |
| `0009-docx-para-formatting.patch` | 扩展 `docx_style_data` 采集段落属性（对齐、缩进、行距、段距、`contextualSpacing`、制表位、五边边框与底纹、分页控制、`framePr` 首字下沉、中文版式、`outlineLvl`）、`sectPr` 版心、`settings` 及 `docx-tab` 标记。 |
| `0010-docx-styles-and-tables.patch` | 扩展 `docx_style_data` 采集表格样式 `tblPr`（边框、边距、bandSize）、`tblStylePr` 的 `pPr`/`shd`/`tcBorders`、以及保留行/格合并的 `cnfStyle`。 |
| `0011-docx-numbering-and-lists.patch` | 扩展 `docx_style_data` 采集完整编号定义（`abstractNums`/`nums`/`picBullets`）并将 `numPicBullet` 图片注入 `MediaBag`。 |
| `0012-docx-sections-and-page.patch` | 扩展 `docx_style_data` 采集文档背景色（`<w:background>`）、各节属性（分栏 `cols`、页面边框 `pgBorders`、页眉水印及继承/截断链）、`sectionId` 上下文、`ColBrk`/`PageBrk` 及图片水印注入 `MediaBag`。 |
| `0013-docx-table-formatting.patch` | 扩展 `docx_style_data` 采集文档内全部表格实例源数据（`tables`：`tblPr`/`tblGrid`/`tblLook`/`trPr`/`tcPr`/`tblpPr`/斜线边框/单元格边距/文字方向/`cantSplit`/`gridBefore`/`gridAfter`）、为表格附加 `data-docx-table-id`，并在开启扩展时补齐因 `gridAfter` 导致的列对齐截断。 |
| `0014-docx-drawings-and-shapes.patch` | 扩展 `docx_style_data` 采集 DrawingML 图片属性、图形/连接线、组合与画布、SmartArt、艺术字、文本框（含链接文本框）与 VML 对象（`drawings`），保留复合图形内嵌图片并在 `Combine` 中保护 `docx-drawing-obj` / `docx-txbx-p` 不被拆散。 |
| `0015-docx-charts.patch` | 扩展 `docx_style_data` 采集 DrawingML 图表（`word/charts/chartN.xml`：柱形/条形、折线/面积、双轴组合、饼图/圆环、散点/气泡、标题/坐标轴/网格线/数据标签/图例与缓存数据）并绑定宿主段落上下文。 |
| `0016-docx-fields-and-refs.patch` | 扩展 `docx_style_data` 采集 `webHidden`、`settings.docVars`、`docProps/core.xml`、结构化域（`TOC`/`INDEX`/`REF`/`PAGEREF`/通用域指令）、保护 `docx-field*` 与嵌套域指令相位，并保留用户命名书签（含空插入点书签）。 |
| `0017-docx-epub-notes.patch` | 采集分节脚注/尾注编号与位置并声明脚本章节。 |
| `0018-docx-east-asian-layout.patch` | 保留 `w:ruby` 拼音与东亚排版（`eastAsianLayout`、竖排文本框与分节方向）。 |
| `0019-docx-eq-and-section-content.patch` | 保留字符排版 `EQ` 域指令分片与有效非空节判定。 |
| `0020-docx-internationalization.patch` | 扩展 `docx_style_data` 采集段落 `w:bidi`、表格与表样式 `w:bidiVisual`、run `w:rtl`/`w:cs` 标记，以及 OOXML `w:start`/`w:end` 逻辑边框回退。 |

## 如何应用

在干净的 `upstream/`（或任意 3.13 工作树）上：

```bash
# 推荐：脏树 / 已打过补丁会失败，不做自动冲突解决
../scripts/apply-patches.sh          # 默认目标：仓库根下的 upstream/
../scripts/apply-patches.sh /path/to/pandoc-3.13
```

等价手工步骤：

```bash
cd upstream
git rev-parse HEAD   # 必须是 30b135468435dc4fbccfc2694508fa8e3e9ddc33
git status --porcelain   # 必须为空
git am --reject ../patches/0001-docx-style-extension.patch \
                 ../patches/0002-docx-source-capture.patch \
                 ../patches/0003-docx-source-tests.patch \
                 ../patches/0004-docx-prefix-independent-namespaces.patch \
                 ../patches/0005-docx-pstyle-missing-parent.patch \
                 ../patches/0006-docx-legacy-math.patch \
                 ../patches/0007-docx-legacy-math-tex-annotation.patch \
                 ../patches/0008-docx-char-formatting.patch \
                 ../patches/0009-docx-para-formatting.patch \
                 ../patches/0010-docx-styles-and-tables.patch \
                 ../patches/0011-docx-numbering-and-lists.patch \
                 ../patches/0012-docx-sections-and-page.patch \
                 ../patches/0013-docx-table-formatting.patch \
                 ../patches/0014-docx-drawings-and-shapes.patch \
                 ../patches/0015-docx-charts.patch
```

`git apply --check` 也可先验。不要用 `-3` / `--3way`。失败时 `git am --abort`，不要手改后假装 series 已过。

## 打补丁之后如何编译

在 xpandoc 根目录先载入锁定 GHC-WASI 环境，再运行 `node scripts/build.mjs`。独立配置与冻结依赖位于 `build-support/legacy-math/`，不覆盖 `upstream/cabal.project`。见 [构建说明](../build-support/legacy-math/README.md)。

原生 `cabal build pandoc-cli` 可用于调试；交付与验收使用 `dist/pandoc.wasm`。

Haskell 采集测试（0003）：

```bash
cabal test test-pandoc --test-options='--pattern=Docx\ style\ data'
# 或直接跑已链接的 test-pandoc --pattern 'Docx style data'
```

未打补丁的官方 `pandoc.wasm` **没有** `docx_style_data`。请求增强必须在 Wrapper 层失败，不能静默丢掉样式。
