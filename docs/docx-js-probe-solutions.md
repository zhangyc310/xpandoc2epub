# docx-js 转 EPUB 的四项布局与底纹修复方案

依据[两轮测试记录](docx-js-probe-audit.md)，本方案针对第二轮仍能复现的问题。建议先修复会遮挡文字的列表编号和影响七份样本的表格，再修复引导行和条纹底纹。修改范围集中在样式解析和写出层。保留已经接入的富对象管线，不重复实施第一轮建议。

## 基线和结论

核对源码提交 `4c5384bb384a2caf979e615aead4a6a33b70d0f5`。第二轮未提交的工作已进入新基线，当前 SDK bundle 的 SHA-256 仍为 `c0aabf6682c46645aefd33c60a5a54ed0720191b2a01dbb26bc941b4459f2bfa`。本次复用第二轮解包的 JS EPUB，在 Chrome 中禁用页面脚本，以 390 和 720 CSS 像素宽度加载指定章节。每个视口重新载入页面，临时样式仅作用于当前页面。

| 优先级 | 问题 | 根因 | 验证结果 |
|---|---|---|---|
| P1 | C04 编号裁切 | 段落悬挂缩进被行内块标记继承，文字再次向左偏移 | 两种视口下首编号起点均从 −5.94 移至 22.39 px |
| P1 | 七份文档表格溢出 | 表宽与列宽分别受绝对值约束，单元格内容还可越界 | 分步放松约束后七个问题章节的页面宽度均降至 390 px |
| P1 | C10 引导行超宽 | 行宽占满父容器后又增加 32 px 左缩进 | 720 px 视口的页面宽度从 730 降至 720 px |
| P2 | C07 水平条纹丢失 | 颜色解析返回 unsupported，单元格只写纯色 | 已核对原文、告警及代码分支，尚未实现条纹 |

以上是诊断结果。临时覆盖没有写回 EPUB，未改引擎，也没有完成修复后验收。

## 1. C04 保留悬挂缩进，清除标记内部的重复缩进

[段落布局](../docx-js/packages/ir-style/src/layout/paragraph-layout.ts#L246)将 hangingTwips 除以 20 并取负，生成 pt 单位的 text-indent。[写出器](../docx-js/packages/writers/src/shared/render-core.ts#L752)将编号文字放入 span。[基础 CSS](../docx-js/packages/writers/src/shared/base-css.ts#L91)将标记设为 inline-block，未重置继承的 text-indent。父段落用负缩进定位标记，标记内部首行又按同一值缩进。

**隔离实验**　在 C04 的 ch001.xhtml 里只给 .docx-list-marker 设置 text-indent: 0。首个编号的文字 Range 左边界向右移动 28.328 px，与原计算缩进 −28.333 px 的绝对值一致。页面 scrollWidth 无法反映这种左侧裁切。

**建议改法**　在基础样式的 .docx-list-marker 加入 `text-indent: 0`。保留段落缩进、标记宽度和右侧间距。若生成的格式类覆盖该声明，先检查样式生成顺序。不要对所有 li、p 或 span 重置。图片项目符号没有内部文本行，单独检查其元素边界。

**验收**　覆盖全部四章，保留 51 个 li 和两个图片项目符号。检查 1、1.1、1.1.1、中文编号、重启编号和换行后的首字位置。用 Range 测文字左右边界，另测图片框。确认标记不遮正文、续行仍对齐。

## 2. 表格按可用宽度收缩，保留列宽比例

[宽度转换](../docx-js/packages/ir-style/src/layout/table-layout.ts#L147)将 dxa 转为绝对 pt。[表级分支](../docx-js/packages/ir-style/src/layout/table-layout.ts#L260)写入 tblW、table-layout 和缩进。[单元格分支](../docx-js/packages/ir-style/src/layout/table-layout.ts#L402)优先取 tcW，仅在缺少有效宽度时才按 tblGrid 和 colspan 计算百分比。因而即使表本身有宽度上限，固定布局下各列仍能撑大表格。[表格写出](../docx-js/packages/writers/src/shared/render-core.ts#L879)直接返回 table，当前没有局部滚动容器。

### 分步实验

表中均为 390 px 视口下的 document.documentElement.scrollWidth。C10 测 ch003.xhtml，其余测 ch001.xhtml。先应用第 3 节的引导行实验以隔离 C10，两项单独测量的原始值相同。A、B、C 依次累加。

| 样本 | 原始 | A 限表宽 | B 再放开单元格宽度与换行 | C 再限制图像 |
|---|---:|---:|---:|---:|
| C07 | 671 | 671 | 390 | 390 |
| C08 | 632 | 632 | 403 | 390 |
| C10 | 632 | 632 | 390 | 390 |
| C12 | 630 | 630 | 390 | 390 |
| C15 | 428 | 428 | 390 | 390 |
| C16 | 630 | 630 | 390 | 390 |
| C17 | 631 | 631 | 390 | 390 |

```css
/* 仅用于重现实验，正式实现要保留原列比例。 */
table { max-width: 100% !important; }                         /* A */
td, th { width: auto !important; overflow-wrap: anywhere; }   /* B */
td img, td svg { max-width: 100% !important; height: auto !important; } /* C */
```

B 同时改变列宽和换行，不能据此断言每张表都必须强制断词。C08 涉及裁剪图，缩放后还需验证可见区域。另一次实验把所有表格强制设为 100% 宽和固定布局，C07 在 390 和 720 px 下分别撑至 424 和 754 px，故不建议全局强制铺满。

### 实施顺序

1. **保留原始尺寸。** 在回流 EPUB 样式生成阶段处理，避免改写共用 IR 的原始 tcW。对固定宽度表保留原宽为首选尺寸，按父容器扣除有效正缩进后限定上限。自动边距、RTL、负缩进和嵌套表格单独处理。避免使用视口宽度替代父容器宽度。
2. **统一列宽基准。** 对网格完整且总宽大于零的固定布局表，复用现有跨列求和逻辑，按单元格覆盖列宽之和除以网格总宽生成比例。先核对合并、跳列和网格偏移。明确的百分比及自动布局按原语义保留。网格缺失或冲突时保留原始权重，无法可靠归一时交给自动布局并记录降级。避免全局抹掉 tcW。
3. **约束单元格内容。** 普通行内图片和具有 viewBox 的 SVG 等比缩小，裁剪组合应缩放外层整体。仅对允许换行的长文本启用应急断行。保护数学公式、禁止换行单元格、竖排和 RTL 文字。
4. **为不可压缩表格兜底。** 仍超过可读宽度时才考虑局部横向滚动容器。保留 table、标题、表头、锚点和分页语义，验证目标阅读器对 overflow 的支持。不能用全页 overflow:hidden 隐藏内容。

**验收**　390、720 px 下扫描所有章节，同时加测 320 px、字体放大和嵌套表格。页面 scrollWidth 不超过 clientWidth + 1 px。复查 C07 全部 20 张表及负缩进样例、C08 裁剪、C16 RTL 列顺序。宽屏保留原本较窄的表格宽度。额外检查文字没有被隐藏，局部滚动时最后一列可到达。

## 3. C10 引导行按缩进后的剩余宽度布局

[行类型选择](../docx-js/packages/writers/src/shared/render-core.ts#L672)把带引导符的段落输出为 docx-tab-leader-row。[基础样式](../docx-js/packages/writers/src/shared/base-css.ts#L137)使用 flex 和 width:100%，左右内容均不收缩。段落样式还保留了左边距。

在 ch003.xhtml 的“计算域[1]”行，父容器宽 675.219 px，行本身也宽 675.219 px，左边距另占 32 px。只改 `.docx-tab-leader-row { width: auto; }` 后行宽为 643.219 px，恰好少 32 px，页面恢复至 720 px。390 px 下另有表格溢出，需要同时处理第 2 节。

**建议改法**　移除该块级 flex 行显式的 100% 宽度，保留段落缩进。仅当长标题仍溢出时，再允许标题侧收缩、设置 min-width:0 和自然换行，保留页码侧完整。引导符可先缩短。不要同时修改 C13 公式行的网格规则。

**验收**　检查多级目录、长标题、带点引导符及数字与链接对齐。核对 C10 锚点目标，复测 C13 两行公式居中及编号靠右。

## 4. C07 水平条纹保留双色信息并提供纯色回退

原文“横条纹底纹”单元格的 tcPr 包含以下属性。

```xml
<w:shd w:val="horzStripe" w:color="9DC3E6" w:fill="DEEAF6"/>
```

[颜色解析器](../docx-js/packages/ir-style/src/color/color-resolver.ts#L374)处理百分比混色和纯色后，将 horzStripe 归为 unsupported 并发出 SHADING_UNSUPPORTED。[单元格样式](../docx-js/packages/ir-style/src/layout/table-layout.ts#L458)只接受 solid，因而该分支没有写入图案或回退底色。[CSS 注册表](../docx-js/packages/ir-style/src/css/css-registry.ts#L46)还需核对允许的背景属性。

**建议分两步实施。**

1. 在保留颜色且非 reader 模式下，先用现有主题色解析流程分别解析 fill 与 color。即使暂不支持图案，也尽量保留有效底色 #DEEAF6，并保留降级告警。不要把条纹当作百分比混色。
2. 为已支持的 horzStripe 增加结构化图案结果，记录前景、背景和类型。由内部固定模板生成水平方向条纹，底层仍保留 background-color。若选用 repeating-linear-gradient，沿垂直方向重复颜色带，间距以 Word 样稿校准。仅允许受控模板和已解析颜色，逐层验证 CSS 注册、清洗和 EPUB 输出，不开放任意背景字符串或外部 URL。目标阅读器不支持时应能显示底色。

**验收**　检查双颜色、主题色、自动色、nil、clear、pct 与未知图案。reader 模式和关闭保留颜色时不能强加底纹。只有在真实生成条纹时才移除该分支的不支持告警。未知图案继续保留诊断。

## 5. 实施与回归清单

- 将列表、引导行、表格和底纹拆成独立改动。列表与引导行先补 [Writer 测试](../docx-js/packages/writers/test/dj11-shared-render.test.mjs)，表格补 [布局测试](../docx-js/packages/ir-style/test/dj08-layout.test.mjs)，底纹补 [颜色测试](../docx-js/packages/ir-style/test/dj06-resolve-color-font.test.mjs)。使用最小合成样本，不提交本机文档。
- 共享样式同时影响 HTML 与 EPUB。按变更范围检查 SDK、Sites、脑图适配器，避免在共享层强制所有输出使用 EPUB 策略。
- 在 docx-js 目录运行 npm run typecheck、npm run build 和 node --test packages/*/test/*.test.mjs。记录新 bundle SHA-256，重新生成 16 本，单独存放结果。上一轮的 110 项通过仅作基线。
- 对新 EPUB 重跑内置校验、片段链接、图像加载、文字边界和页面宽度检查。保留 C05 图片水印、C09 七幅图表、C11 注释往返、C13 十八个 MathML、C14 拼音与带圈字符的回归检查。对照 Word 检查版式，再单独记录 EPUBCheck 和实际阅读器结果。
- 本机实验脚本和输出位于 eval-output/recheck/layout-test.py、layout-test.txt。在该目录执行 python3 layout-test.py 可重测旧样本，依赖第二轮 view/js 解包目录、Playwright 和 Chrome。正式回归须加载新产物，关闭全部临时覆盖。
