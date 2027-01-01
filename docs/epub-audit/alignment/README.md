# 段落、表格和图形对齐复核

[表格继承与开关计算](../inheritance/README.md) · [89 条逐项复核](../inheritance/ledger.csv) · [最新三方属性明细](../inheritance/comparison.csv)

[自动测试体系](../../docx-epub-testing.md) · [上一轮三方基线](../three-way/README.md) · [最终明细](comparison.csv) · [分类计数](counts.txt) · [262 本规范报告索引](checks.csv)

## 本轮结论

同一批 17 份输入，按文档、原稿运行 ID 和属性联结 14,062 条记录。只比较 jc 的 3,455 条，3,453 条双方匹配。上轮 1,936 条仅 JS 匹配的记录全部恢复，另 27 条由测量方式修正。原先两侧均匹配的 1,490 条没有退化。C16 p28/r1 为泰文，原稿默认 both，两个引擎采用 start，保留为策略差异。C10 p130/r6 为 INDEX 的纸页缓存，回流正文中无法定位。上述数字按文字运行统计，不能当成独立段落或缺陷数。

|上一轮 → 本轮|数量|依据|
|---|---:|---|
|两侧匹配 → 两侧匹配|1,490|原匹配项不变|
|仅 JS 匹配 → 两侧匹配|1,936|增强 Lua 修复|
|两侧差异 → 两侧匹配|27|24 条文本框及 SVG、3 条分散对齐测量修正|
|两侧差异 → 两侧差异|1|泰文|
|待定 → 待定|1|索引缓存|

## 修复及回归

1. 8fd5a42。para.lua 构造了 jc=both 的 CSS，但在没有其他显著属性时最终返回 nil。现在保留两端对齐，继续沿用东南亚文字专门策略。C01 p9/r1、C03 p12/r1 和 p16/r1 增加断言。575c4fa 修复本轮截图发现的间距副作用。原先复用 docx-p 导致仅有对齐声明的普通 p 边距被清零，现在使用独立容器并保留原始段距。[Go 前](before-go-body.png) · [Go 后](after-go-body.png) · [JS 前](before-js-body.png) · [JS 后](after-js-body.png)
2. 6e52284。表格样式链的段落对齐位于文档默认与段落样式之间。按整表、纵横条带、列、行、角单元格顺序应用当前上下文启用的条件，保留段落与直接格式优先级。Pandoc Plain 单元格用局部 div 承载对齐，不给其他普通 Plain 应用表格格式。C03 p26/r1 和 C07 p6/r1 做定点断言。条件分支未逐一穷举，独立原稿解析器目前仍仅提取基础表格样式的段落属性。[Go 前](before-go-table.png) · [Go 后](after-go-table.png) · [JS 前](before-js-table.png) · [JS 后](after-js-table.png)
3. 575c4fa、66907dd。比较器读取最近的文本框段落，SVG 优先取 textPath 再取 text 的 text-anchor。两端对齐且末行也分散时按 distribute 比较。C02、C08 均设置原稿锚点断言。这些检查验证对齐属性，未据此断言所有字形的几何位置正确。
4. 9012c83。trace 增加开关的 raw 值。C03 p7 的 21 条加粗差异来自父级 21 开启、子级 3 显式关闭。原稿文字说明要求不加粗，两个输出确实不加粗，独立模型逐级切换得到 true。另 1 条 p19/r4 的字符样式 a6 与 a7 均开启，两个输出保留粗体，独立模型算得 false。两类争议原样保留，未将基准改成跟随输出。待用 Word 实际排版及更多受控样本仲裁。

## 证据和复现

C01/C03/C07 的 [修复前](zero.csv)、[仅修复普通段落](one.csv)、[继续修复单元格](two.csv) 是阶段性切片，最终数据以 comparison.csv 为准。截图为相同 Chrome、390×620 视口的已解包章节。未做专用阅读器或 Microsoft Word 的视觉验收。

按[测试说明](../../docx-epub-testing.md)构建并运行。最终 Go 二进制 SHA-256 为 42f15b1c5a01ffc2748dea2f7decb35f42219c06d41b17d9cb154eb63431b165，pandoc.wasm 未变。全流程 131 份 DOCX、262 份 EPUBCheck 报告均无消息。更新最终 SVG 和末行采集规则后复用这批未变化的 EPUB 重新执行 compare.py，断言通过。原稿测试 6/6、Lua 20/20。网站同步提交 1dc19ee，typecheck、npm test（含 EPUBCheck）、build 通过，未发布。大体积中间证据保留在本机 docs/go-wazero/standalone/evidence/local/epubcheck/align，最终比较统计见 latest。
