# DOCX 转 EPUB 对比与 docx-js 原因分析

## 第二轮复测（当前工作区）

本轮使用 Node 25.1.0 和现有 SDK bundle，SHA-256 为 `c0aabf6682c46645aefd33c60a5a54ed0720191b2a01dbb26bc941b4459f2bfa`。Git HEAD 未变，工作区源码已有改动，通用 SDK 已调用 processRichObjects、processDrawings、processCharts。下方第一轮原因与行号仅对应旧版。

16 份 DOCX 的 SHA-256 与两轮 SDK 报告一致。新版重新转换 16/16，旧 WASM 输出作为对照。包级测试 `node --test packages/*/test/*.test.mjs` 通过 110/110。16 本通过 ZIP、mimetype、XML 和内置 validateEpub 检查。59 个 XHTML 中检查了 90 个本地片段链接，目标均存在。未运行外部 EPUBCheck、独立阅读器或逐页 Word 对照。

| 样本 | 第二轮结果 | 验收范围 |
|---|---|---|
| C09 | SVG 从 0 恢复到 7 | 核对七幅图的标题和标签，首屏柱形图与堆积条形图可见，未逐点核对数值 |
| C14 | 缩小文字型和增大圈号型重新显示，保留 11 个 ruby | 首屏抽查，未覆盖所有竖排效果 |
| C08 | 18 个 img、25 个 SVG，与 WASM 数量相同 | 首屏图片可见，尚未逐图验证位置与裁剪 |
| C05 | 出现 1 个带 washout 类的图片水印 | 在水印段落截图确认可见 |
| C13 | 18 个 MathML，公式居中，编号靠右 | 720 px 抽查两行，390 px 抽查 F=ma |
| C04 | 51 个 li 和 2 个图片项目符号 | 列表结构恢复，首个编号仍被部分裁切 |

### 本轮仍需处理的问题

1. **C04 一级编号越过左边界。** Chrome 390 和 720 px 下，首章第一个 docx-list-marker 的文字 Range 左边界均为 −5.94 px。标记和父元素的计算 text-indent 均为 −28.33 px。建议检查继承的负缩进，复测各级编号及换行后的悬挂缩进。
2. **窄屏表格撑宽正文。** Chrome 禁用脚本，以 390 和 720 px 视口打开所有正文及注释页，无未加载的 img。下表记录 390 px 时的页面 scrollWidth。需检查固定列宽及表格容器，确保普通段落不随表格一起横向滚动。
3. **C10 宽屏仍有溢出。** 720 px 下 ch003.xhtml 的“计算域[1]”制表符引导行右边界达到 730 px，需单独检查行宽及缩进。
4. **C07 水平条纹底纹不支持。** 唯一转换告警为 SHADING_UNSUPPORTED，属性 shd，值 horzStripe。20 张表均存在。转换告警与 EPUB 包校验结果分开统计。

| 样本 | 390 px 下页面宽度 | 最右侧表格内容 |
|---|---:|---|
| C07 | 671 px | 固定列宽 |
| C08 | 632 px | 原图与裁剪 |
| C10 | 632 px | 域代码与结果 |
| C12 | 630 px | 项目、数量、备注 |
| C15 | 428 px | 姓名与职责 |
| C16 | 630 px | 阿拉伯语表格 |
| C17 | 631 px | 单元格示例 |

本机新版 EPUB 在 `probe-docx-js-epub/`。第一轮副本保留在 `eval-output/dual/js/`。本轮报告、截图、检查脚本和日志保存在 `eval-output/recheck/`，其中 index.html 对照上轮 WASM 与本轮 JS。仅进行复测，未修改引擎代码。

---

## 第一轮结论与适用范围

16 份 probe DOCX（C01–C17，缺 C06）两端各生成 16 本。优先处理 C09 图表和 C14 带圈字符静默丢失，再复核 C08 绘图。三者都涉及通用 SDK 未运行富对象处理步骤。C05 图片水印、C13 编号对齐和 C04 列表语义各有独立原因。此次仅加注释，未修复。

本次测的是 SDK 默认 convertDocxToEpub。对照 [Sites 适配器](../docx-js/packages/sdk/src/adapters/sites-docx/pipeline.ts)，该入口已依次调用 processRichObjects、processDrawings、processCharts，并合并 CSS。本文不能推断网站也有相同问题，也未验证直接接入这些步骤就能修复全部样本。

## 修复优先级建议

| 优先级 | 样本 | 已观察到的影响 | 首先检查 |
|---|---|---|---|
| P0 | C09 图表 | 7 个图表均未显示，无告警 | 图表关系解析后是否生成 SVG 或可读替代 |
| P0 | C14 中文特殊排版 | 带圈字符消失，12 个 EQ 域没有缓存子内容，无告警 | 无缓存时是否按指令生成显示内容 |
| P1 | C08 图片与绘图 | JS 正文缺少 SVG，图片数量也有差异 | 图形转换、组合对象和备用图像去重 |
| P1 | C05 页面与分节 | 图片水印已读入，章节没有引用 | 图片水印写出与媒体打包 |
| P1 | C13 公式 | 公式与编号未分别居中、靠右 | 段落制表位与可回流布局 |
| P2 | C04 编号与列表 | 可见编号缺少原生列表层次 | 段落编号到列表块的转换 |

P0 表示有明确内容丢失，P1 表示重要对象或排版存在缺口，P2 表示结构语义和兼容性需要改善。优先级仅用于安排复测和修复。

## 两个入口的处理流程

下表按执行顺序列出与本次问题有关的阶段。通用 SDK 列对应实际生成的 EPUB，Sites 列来自[适配器源码](../docx-js/packages/sdk/src/adapters/sites-docx/pipeline.ts#L276)，未在网站运行这些样本。

| 阶段 | 通用 SDK | Sites 适配器 |
|---|---|---|
| 输入与解析 | 读取 DOCX、解析 OOXML | 读取 DOCX、解析 OOXML |
| 公式与样式 | 处理 OMML、旧公式，解析样式 | 处理公式并解析样式 |
| 域、注释与东亚排版 | 未调用 processRichObjects | processRichObjects(styled.ir, …) |
| 绘图 | 未调用 processDrawings | processDrawings(richRes.ir, …) |
| 图表 | 未调用 processCharts | processCharts(drawingsRes.ir, …) |
| 后续处理 | 可选文献重排、资源处理、EPUB 写出 | 合并富对象 CSS 和告警，后续处理资源并写出 EPUB |

建议先在同一批输入上比较两个入口的中间结果，再决定如何共用处理步骤。重点核对包资源、drawingNodes、CSS、告警是否传到后续阶段。C05、C13、C04 还需分别验证写出和结构转换。对于没有生成可见内容的图表或域，建议报告对象位置、类型和失败原因，并将无提示丢失设为回归失败条件。

## 证据与复测条件

### C09 图表消失，优先级高

原文 7 个 c:chart，WASM 正文有 7 个 SVG，JS 正文无 SVG 和 img，首屏只剩图表说明。JS 报告 warnings 为空。
[读取器](../docx-js/packages/ooxml-reader/src/body/body-reader.ts) 已识别图表。inspectDocx 找到 7 个 drawingType=chart 节点，首项指向 word/charts/chart1.xml。
[通用管线](../docx-js/packages/sdk/src/core/pipeline.ts) 的 runCoreReadMathStyle 在样式解析后没有运行 processCharts。[共享渲染器](../docx-js/packages/writers/src/shared/render-core.ts) 的行内 drawing 分支只消费 SVG、子内容或媒体。只有 chartPartPath 时没有输出，也不会进入 SVG 清洗失败告警。

首个图表的 IR 摘录如下。可用 relId 和 chartPartPath 将对象追溯到 DOCX 包中的图表数据，再检查[图表引擎](../docx-js/packages/rich-objects/src/charts/chart-engine.ts)的输出。

```json
{
  "kind": "drawing",
  "drawingId": "d_1",
  "drawingType": "chart",
  "anchorType": "inline",
  "widthPx": 566.93,
  "heightPx": 272.13,
  "alt": "图表 1",
  "relId": "rId4",
  "chartPartPath": "word/charts/chart1.xml"
}
```

复测时按图表关系逐一核对 7 项的系列、坐标轴、图例与数值。未支持的类型应提供可读替代并报告原因。

### C14 带圈字符消失，优先级高

缩小文字型、增大圈号型两行只剩标签。原文把 EQ 指令拆成多段 instrText，检查 IR 可见已拼成如 `eq \o\ac(○,1)`，12 个 EQ 节点的 children 都为空。通用入口跳过[东亚处理器](../docx-js/packages/rich-objects/src/east-asian/east-asian-processor.ts)，共享渲染器的 field 分支只渲染子节点，空缓存直接变成空输出。JS 报告无告警。两端都保留了 11 个 ruby，这项不能证明 EQ 排版正确。

[域写出分支](../docx-js/packages/writers/src/shared/render-core.ts#L471)使用以下语句生成可见内容。12 个 EQ 节点均为 `children.length === 0`，因此即使 instruction 中保留了完整指令，这一步也没有文字可以输出。

```typescript
const rendered = renderInlines(node.children);
```

复测逐项检查 12 个域的内容、外框和双行布局，分别覆盖有缓存和无缓存的域，避免重复显示。

### C08 绘图缺口，需按对象核对

WASM 有 18 个 img、25 个 SVG，JS 有 15 个 img、0 个 SVG。IR 中仍有 6 个 shape、3 个 connector、2 个 group，以及 SmartArt、艺术字和画布。通用入口没有把 drawingNodes 和包资源交给 processDrawings，无法依靠该步骤生成 SVG。子内容或已有图片仍可能显示。标签数不能直接换算为丢失对象数，尤其要排除组合图、嵌套 SVG 和 VML 备用表示。

复测按对象 ID 对照形状、连接线、文字、层次与裁剪，确认每个对象只展示一次。尚未逐个定位三处 img 数量差异。

### C05 图片水印缺失

原文 header5.xml 有 WordPictureWatermark1。IR 已含 kind=image、mediaId=media_1、washout=true。WASM 正文引用 file0.png，JS 正文没有 img。[EPUB 写出器](../docx-js/packages/writers/src/epub/epub-writer.ts) 生成 wmHtml 时只处理文字水印，图片分支得到空字符串。复测同时检查图片引用、淡化效果、所属节及文字水印，避免将页眉内容重复插入正文。

图片水印 IR 摘录如下。washout 记录了原文的淡化设置。

```json
{
  "kind": "image",
  "mediaId": "media_1",
  "headerType": "default",
  "gain": "19661f",
  "blacklevel": "22938f",
  "washout": true
}
```

写出器中的条件使图片水印进入空字符串分支。

```typescript
const wmHtml =
  slice.watermark?.kind === 'text' && slice.watermark.text
    ? `<div class="docx-watermark">${escapeXmlText(slice.watermark.text)}</div>\n`
    : '';
```

### C13 公式编号对齐

原文 18 个 oMath，两端均有 18 个 MathML。首屏 F=ma 等带编号公式在 JS 中靠左，编号紧随公式。Word 在同一段落设置居中和右对齐制表位（4513 与 9026 twip）。IR 有 4 个 tab，共享渲染器统一写为 docx-tab，生成 CSS 仅以 inline-block 和 min-width: 2em 留白，无法表达两个不同锚点。复测宽屏公式居中、编号靠右，窄屏不重叠，并单独检查矩阵及分式。

原文 F=ma 所在段落的两个制表位如下。

```xml
<w:tabs>
  <w:tab w:val="center" w:pos="4513"/>
  <w:tab w:val="right" w:pos="9026"/>
</w:tabs>
```

JS 生成的样式对两处制表符应用同一规则，没有保留两种对齐方式和目标位置。

```css
.docx-tab {
  display: inline-block;
  min-width: 2em;
}
```

### C04 列表语义

原文有 51 个显式 numPr，WASM 有 51 个 li。JS 的 4 个正文章节共 56 个文字标记和 2 个图片标记，0 个 li。首章可见 1、1.1、1.1.1 等编号。显式 numPr 与继承样式产生的标记不宜直接相减。
[样式层](../docx-js/packages/ir-style/src/index.ts) 将 markerText 写到段落属性。IR 有 77 个段落和 7 个标题，无 list 块。共享渲染器在段落中输出 span 或图片，仅 list 块生成 ol/ul 和 li。复测嵌套层级、重新起号、标题编号及图片项目符号，避免原生序号与自定义标记叠加。

## 其他样本与限制

C07 原文与两端各 20 张表，合并单元格与跨页布局未逐一验收。C11 原文 11 个脚注引用、3 个尾注引用，两端各 14 个 noteref 和 14 个 doc-backlink。JS 单列 notes.xhtml，WASM 在章节内组织，尚未逐条点击。C01、C02、C03、C10、C12、C15、C16、C17 仅完成转换、结构统计与首屏截图，未判定完整保真度。

Chrome 720 × 900，加载解包后首章，禁用脚本。统计全部 ch*.xhtml，注释另查全部 XHTML。首屏截图不能替代 Word 逐页对照、阅读器验收或 EPUBCheck。EPUBCheck 下载超时。原因判断依据样本、IR 与静态调用链，未做修复后回归。

## 源码注释与验证记录

本轮在 3 个 TypeScript 文件的 6 处添加了 13 行注释。链接行号对应加注释后的工作区。

| 代码位置 | 记录内容 |
|---|---|
| [SDK 样式处理之后](../docx-js/packages/sdk/src/core/pipeline.ts#L195) | C08、C09、C14 共用的处理步骤缺口 |
| [制表符](../docx-js/packages/writers/src/shared/render-core.ts#L326) | C13 两个制表位被统一处理 |
| [域结果](../docx-js/packages/writers/src/shared/render-core.ts#L471) | C14 空缓存没有可见子内容 |
| [行内绘图](../docx-js/packages/writers/src/shared/render-core.ts#L518) | C09 只有图表路径时没有输出与告警 |
| [段落标记](../docx-js/packages/writers/src/shared/render-core.ts#L572) | C04 文字标记与原生列表的区别 |
| [章节水印](../docx-js/packages/writers/src/epub/epub-writer.ts#L375) | C05 只输出文字水印 |

- docx-js 生成的 16 本 EPUB 均通过 ZIP 完整性、mimetype、章节存在性和 XHTML、OPF XML 解析检查。独立副本位于本机 `probe-docx-js-epub/`。
- 已核对文档链接、Git 空白错误以及三个源码文件与 HEAD 的差异，新增行均为注释。原始样本及已有 EPUB 保持不变。
- 未修改转换逻辑，未执行修复后回归，未提交、推送或部署。

## 复现基线

- Git ae9f6fbd1ca7e6a3ebbe51326c3bcb880c8b93e6，Node 25.1.0
- dist/manifest.json SHA-256 59b1e0ae1606132718c90d8fe9bac69edc1d6220e8a868230a99de911eab49f3
- dist/pandoc.wasm SHA-256 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351
- docx-js/packages/sdk/dist/index.bundle.js SHA-256 20d9b8cd6b16820145580f815c1b2ff79b08e3023c044fa56102c19be0ae66a1
- 在仓库根目录对每份输入运行下列命令，使用独立输出路径。JS 另用 inspectDocx(input, {profile: 'epub-reflow'}) 查看写出前的 IR。

```sh
node packages/cli/pandoc-plus.mjs "$input" --engine=wasm -o "$wasm_epub"
node --input-type=module - "$input" "$js_epub" <<'JS'
import fs from 'node:fs'
import {convertDocxToEpub} from './docx-js/packages/sdk/dist/index.bundle.js'
const result = await convertDocxToEpub(fs.readFileSync(process.argv[2]))
fs.writeFileSync(process.argv[3], result.epubBytes)
console.log(result.report.warnings)
JS
```

本机留档位于 eval-output/dual/，含 index.html、counts.txt、view/ 截图及两端产物。样本和输出未纳入源码。
