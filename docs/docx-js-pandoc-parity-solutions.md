# 复现、根因与最小修复

本轮只改测试材料。先处理 001–003 的交付阻塞，再处理 004–008、019–020、024。021 为 WASM 问题。其余按模板与语义复核。编号是根因索引，读者对比的优先级与具体证据见各条。全书问题覆盖到各子项并不代表每段均发生损坏。

## 证据约定

子项按原顺序取一个复现点，其他受影响项目可在 [对照页](../eval-output/epub-parity-audit/index.html) 用优先级和编号查阅。源码除 filters 与 upstream 外相对 docx-js/packages。XHTML 片段是定位摘要，保留的整文件与 JSON 才是完整证据。与封装相关的问题以 OPF、NCX、nav 或外检为准，正文图片只供定位。

- WASM 取 dist/source-build-manifest.json 的 checkoutHead，Docx.hs、Docx/Parse.hs 与 Writers/EPUB.hs 按 Git 对象核对。Writers/EPUB.hs:877–884 写 NCX，994–1007 写 landmarks。filters/docx-style.lua:1223 调图表模块，1796 起处理注释。表格见 filters/lib/table.lua，编号见 numbering.lua。
- SDK 的 convertDocxToEpub 在 sdk/src/core/pipeline.ts:444–452 选择 epub-reflow。runCoreReadMathStyle 经 OOXML、数学、样式、富对象，再到 runAssetStage 和 writer。每本 docx-js/reports/Cxx.json 保存 ir、css、report 与 validation。未重新编译 Haskell，未将另一份工作树代码当作构建时源码。
- [隔离包实验](../eval-output/epub-parity-audit/scripts/experiment.py) 对新生成包移除冗余隐藏自引用、按先序重编号、去掉受禁方向声明和废弃角色。16/16 过外检。实验没有证明去掉方向后视觉等效，生产实现必须先补足 dir。[布局实验](../eval-output/epub-parity-audit/experiment/layout.json) 与原始截图分开，临时 CSS 仅用于归因。

#### DJ-PARITY-001 landmarks 指回非 spine 的导航文件

- **P1**　影响文档 C01、C02、C03、C04、C05、C07、C08、C09、C10、C11、C12、C13、C14、C15、C16、C17。范围 114 项，全体 114 项。
- 阅读器与验证环境　EPUBCheck 5.3.0，未证明真实阅读器拒绝打开。
- 现象　landmarks 指回非 spine 的导航文件。原稿预期　整书导航由封装生成。
- Pandoc WASM　外检 16/16 合格。docx-js　16 本 nav.xhtml 的 href="#toc" 都产生 RSC-011。
- 原始 XML　[C01-01](../eval-output/epub-parity-audit/source/C01/word/document.xml) <code>&lt;w:p w14:paraId=&quot;62601B6A&quot; w14:textId=&quot;77777777&quot; w:rsidR=&quot;00340A82&quot; w:rsidRDefault=&quot;001026A9&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C01-01 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;中西文分设字体&lt;/w:t&gt;&lt;/w:r&gt;&lt;/w:p&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C01.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C01/EPUB/nav.xhtml) <code>&lt;nav epub:type=&quot;landmarks&quot; id=&quot;landmarks&quot; hidden=&quot;hidden&quot;&gt; &lt;ol&gt; &lt;li&gt; &lt;a href=&quot;text/title_page.xhtml&quot; epub:type=&quot;titlepage&quot;&gt;Title Page&lt;/a&gt; &lt;/li&gt; &lt;/ol&gt; &lt;/nav&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C01/EPUB/nav.xhtml) <code>&lt;nav epub:type=&quot;landmarks&quot; id=&quot;landmarks&quot; hidden=&quot;hidden&quot;&gt; &lt;h2&gt;Landmarks&lt;/h2&gt; &lt;ol&gt; &lt;li&gt;&lt;a epub:type=&quot;toc&quot; href=&quot;#toc&quot;&gt;Table of Contents&lt;/a&gt;&lt;/li&gt; &lt;li&gt;&lt;a epub:type=&quot;bodymatter&quot; href=&quot;Text/ch001.xhtml&quot;&gt;Start of Content&lt;/a&gt;&lt;/li&gt; &lt;/ol&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C01/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C01/EPUB/Styles/styles.css)　无关样式，隐藏 landmarks 不参与正文排版。
- Computed Style　与封装、序列化或策略相关，见上文实测。。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C01-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C01-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C01-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C01.epub.check)
- 原因与证据边界　buildNavXhtml 固定写入自引用，OPF spine 没收录 nav。内置验证只检查资源与普通锚点，未覆盖此约束。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/epub/epub-writer.ts:151,165 buildNavXhtml；writers/src/epub/validate-epub.ts:95 validateEpub。
- 最小修改　保留主目录，去掉冗余的隐藏 toc 自指，保留正文入口。内置校验新增非 spine 内容目标检查。
- 回归风险、增测与验收　16 本无 RSC-011，目录仍可跳转，不能多出空白阅读页。

#### DJ-PARITY-002 嵌套 NCX 覆盖父节点序号

- **P1**　影响文档 C02、C03、C04、C10。范围 30 项，C02-01、C02-02、C02-03、C02-04、C02-05、C02-06、C02-07、C02-08、C02-09、C02-10、C03-01、C03-02、C03-03、C03-04、C03-05、C04-01、C04-02、C04-03、C04-04、C04-05、C04-06、C04-07、C10-01、C10-02、C10-03、C10-04、C10-05、C10-06、C10-07、C10-08。
- 阅读器与验证环境　EPUBCheck，依赖 NCX 的旧阅读器有风险。
- 现象　嵌套 NCX 覆盖父节点序号。原稿预期　标题层级有父子节点。
- Pandoc WASM　NCX 无重复 ID。docx-js　4 本出现 59 条 RSC-005。C02 父节点从 4 起，子孙重复 3。
- 原始 XML　[C02-10](../eval-output/epub-parity-audit/source/C02/word/document.xml) <code>&lt;w:p w14:paraId=&quot;6AD0D253&quot; w14:textId=&quot;77777777&quot; w:rsidR=&quot;00EC0B61&quot; w:rsidRDefault=&quot;00E60C9A&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;w:pageBreakBefore/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C02-10 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;大纲级别&lt;/w:t&gt;&lt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C02.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C02/EPUB/toc.ncx) <code>&lt;navPoint id=&quot;navPoint-0&quot;&gt; &lt;navLabel&gt; &lt;text&gt;C02-段落&lt;/text&gt; &lt;/navLabel&gt; &lt;content src=&quot;text/title_page.xhtml&quot;/&gt; &lt;/navPoint&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C02/EPUB/toc.ncx) <code>&lt;navPoint id=&quot;navPoint-4&quot; playOrder=&quot;4&quot;&gt; &lt;navLabel&gt;&lt;text&gt;大纲 1 级：总体说明&lt;/text&gt;&lt;/navLabel&gt; &lt;content src=&quot;Text/ch002.xhtml#sec-1&quot;/&gt; &lt;navPoint id=&quot;navPoint-3&quot; playOrder=&quot;3&quot;&gt; &lt;navLabel&gt;&lt;text&gt;大纲 2 级：适用范围&lt;/text&gt;&lt;/navLabel&gt; &lt;content src=&quot;Te</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C02/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C02/EPUB/Styles/styles.css)　结构错误，不由 CSS 引起。
- Computed Style　与封装、序列化或策略相关，见上文实测。。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C02-05.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C02-10.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C02-10) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C02.epub.check)
- 原因与证据边界　先递增共享 playOrder，再递归 children，插值父 ID 时计数已改变。EPUB3 可见目录正常不能证明 NCX 正确。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/epub/epub-writer.ts:192–218 buildTocNcx/renderPoints。
- 最小修改　进入节点立刻局部保存 const order = ++playOrder，写出使用该值。校验 NCX 唯一性与连续性。
- 回归风险、增测与验收　含兄弟与孙节点的三层树按阅读顺序编号，重复目标另测，59 条错误清零。

#### DJ-PARITY-003 RTL 在 EPUB 样式表写出 direction

- **P1**　影响文档 C16。范围 3 项，C16-01、C16-02、C16-03。
- 阅读器与验证环境　EPUBCheck，Chromium，Calibre。
- 现象　RTL 在 EPUB 样式表写出 direction。原稿预期　bidi 段落、RTL 单元格和混排。
- Pandoc WASM　无 CSS-001，正文含 19 个 rtl 属性。docx-js　正文含 52 个 rtl 属性，样式表另有 8 个 direction 声明报 CSS-001。
- 原始 XML　[C16-01](../eval-output/epub-parity-audit/source/C16/word/document.xml) <code>&lt;w:bidi/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C16.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C16/EPUB/text/ch001.xhtml) <code>&lt;p&gt;&lt;span class=&quot;docx-normalized-run docx-s-b57d64f5&quot; lang=&quot;ar-SA&quot;&gt;&lt;span dir=&quot;rtl&quot;&gt;مرحبا بالعالم، هذه فقرة من اليمين إلى اليسار.&lt;/span&gt;&lt;/span&gt;&lt;/p&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C16/EPUB/Text/ch001.xhtml) <code>&lt;p class=&quot;docx-fmt-535a0862&quot; dir=&quot;rtl&quot;&gt;&lt;span class=&quot;docx-fmt-a3a10f6a&quot; dir=&quot;rtl&quot; lang=&quot;ar-SA&quot;&gt;مرحبا&lt;/span&gt;&lt;span class=&quot;docx-fmt-a3a10f6a&quot; dir=&quot;rtl&quot; lang=&quot;en-US&quot;&gt; &lt;/span&gt;&lt;span class=&quot;docx-fmt-a3a10f6a&quot; dir=&quot;rtl&quot; lang=&quot;ar-SA&quot;&gt;بالعال</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C16/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C16/EPUB/Styles/styles.css)　styles.css 第 295、300、323、338、361、369、421、458 行。
- Computed Style　样本匹配元素 [5, 3]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C16-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C16-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C16-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C16.epub.check)
- 原因与证据边界　段落、表格及文字方向同时进入样式注册和 HTML 属性。删掉声明的隔离包只验证了规范层。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ir-style/src/index.ts:91 buildRunCssDeclarations；ir-style/src/layout/paragraph-layout.ts:167 resolveParagraphLayout；ir-style/src/layout/table-layout.ts:269 resolveTableLayout；writers/src/epub/epub-writer.ts:328 writeEpub。
- 最小修改　仅 EPUB 输出将方向投影到 dir，补足行内与表格属性后过滤禁用声明。保留网页输出。
- 回归风险、增测与验收　零 CSS-001，逐行检查阿拉伯文、希伯来文、标点、数字及首列方位。

#### DJ-PARITY-004 分脚本缩放互相遮挡

- **P1**　影响文档 C01。范围 1 项，C01-06。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　分脚本缩放互相遮挡。原稿预期　200% 与 50% 中西文均应连续可辨。
- Pandoc WASM　720 下中文从 x=98.66 开始，宽 128，Scale 可辨。docx-js　同一行中文 [111.72,239.72]，英文 [175.72,245.03]，相交 64px。320/24 整章宽 382。
- 原始 XML　[C01-06](../eval-output/epub-parity-audit/source/C01/word/document.xml) <code>&lt;w:w w:val=&quot;200&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C01.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C01/EPUB/text/ch001.xhtml) <code>&lt;span class=&quot;docx-normalized-run docx-s-d29bfc80&quot;&gt;缩放文字&lt;/span&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C01/EPUB/Text/ch001.xhtml) <code>&lt;span class=&quot;docx-fmt-6ad1eb52&quot;&gt;缩放文字&lt;/span&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C01/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C01/EPUB/Styles/styles.css)　两个 inline-block 各自 scaleX(2)，布局仍按缩放前的宽度占位。50% 时两段间留空。
- Computed Style　样本匹配元素 [247, 222]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C01-01.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C01-06.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C01-06) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C01.epub.check)
- 原因与证据边界　脚本切分后独立变换。隔离去掉变换使 382 降到 320，证明尺寸来源，不能当作修复。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ir-style/src/resolve/style-resolver.ts:404 splitRunNodeByScript；ir-style/src/index.ts:100–105 buildRunCssDeclarations。
- 最小修改　同一缩放源 run 共用外层，内部保留分字体 span。按缩放后宽度预留空间并允许整体换行。
- 回归风险、增测与验收　200% 连续可辨，50% 无额外空隙，左右不越界。复测 RTL、上下标、字体切换。

#### DJ-PARITY-005 十进制制表位退化成右对齐

- **P1**　影响文档 C02。范围 1 项，C02-05。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　十进制制表位退化成右对齐。原稿预期　金额、数量、比例、差额的小数点对齐。
- Pandoc WASM　四个小数点 x 均为 360。docx-js　依次为 685.61、669.61、677.61、685.61，极差 16px。
- 原始 XML　[C02-05](../eval-output/epub-parity-audit/source/C02/word/document.xml) <code>&lt;w:tab w:val=&quot;decimal&quot; w:pos=&quot;4513&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C02.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C02/EPUB/text/ch001.xhtml) <code>&lt;span class=&quot;docx-normalized-run docx-s-505d1db4&quot;&gt;12&lt;/span&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C02/EPUB/Text/ch001.xhtml) <code>&lt;span class=&quot;docx-fmt-2865c26c&quot; lang=&quot;en-US&quot;&gt; 12 &lt;/span&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C02/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C02/EPUB/Styles/styles.css)　右对齐只保证字符串末端一致，连字符和下划线引导符由边框绘制。
- Computed Style　样本匹配元素 [236, 183]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C02-01.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C02-05.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C02-05) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C02.epub.check)
- 原因与证据边界　buildTabbedContent 的通用分支把 decimal 与 right 映射为同类，未按小数符拆分。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/shared/render-core.ts:626,704–726 buildTabbedContent；writers/src/shared/base-css.ts:174。
- 最小修改　decimal 独立分支按制表位比例放置整数和小数，保留原文字及负号，非数字回退。
- 回归风险、增测与验收　逐字符 Range 差不超过 2px，整数和本地化分隔符可读，回测 C10 引导符和 C13 编号。

#### DJ-PARITY-006 竖排单元格撑宽整章

- **P1**　影响文档 C07。范围 1 项，C07-06。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　竖排单元格撑宽整章。原稿预期　五个方向样例完整可读。
- Pandoc WASM　320/24 下 C07 整章宽 381。docx-js　该表从 x=33.59 开始、宽 326.25，末列文字右缘 342.66，整章宽 360。
- 原始 XML　[C07-06](../eval-output/epub-parity-audit/source/C07/word/document.xml) <code>&lt;w:textDirection w:val=&quot;btLr&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C07.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C07/EPUB/text/ch001.xhtml) <code>&lt;td rowspan=&quot;3&quot; class=&quot;docx-s-d9fe9e6d&quot;&gt;&lt;span class=&quot;docx-normalized-run docx-s-c296c8bf&quot;&gt;纵向合并&lt;/span&gt; &lt;span class=&quot;docx-normalized-run docx-s-7bfef56e&quot;&gt;3&lt;/span&gt; &lt;span class=&quot;docx-normalized-run docx-s-c296c8bf&quot;&gt;行&lt;/span&gt;&lt;/td&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C07/EPUB/Text/ch001.xhtml) <code>&lt;td class=&quot;docx-fmt-98c0bf7c&quot;&gt;&lt;p class=&quot;docx-sized docx-paragraph-sized docx-fmt-6c1343b1&quot;&gt;&lt;span class=&quot;docx-fmt-a723b8c4&quot;&gt;旋转&lt;/span&gt;&lt;span class=&quot;docx-fmt-2865c26c&quot; lang=&quot;en-US&quot;&gt; 270 &lt;/span&gt;&lt;span class=&quot;docx-fmt-a723b8c4&quot;&gt;度&lt;/span&gt;&lt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C07/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C07/EPUB/Styles/styles.css)　auto 表格，max-width:100%，末列 sideways-lr，实际可用 252.81px。
- Computed Style　样本匹配元素 [1625, 1850]，{'line-height': ['29.8659px', '37.3324px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C07-03.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C07-06.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C07-06) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C07.epub.check)
- 原因与证据边界　最小内容宽度与竖排、内边距共同限制收缩。隔离把表变成滚动块后整章回到 320，文字仍需局部滚动。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ir-style/src/layout/table-layout.ts:208,420–436 resolveTableLayout；writers/src/shared/render-core.ts:816 renderTable；writers/src/shared/base-css.ts:35。
- 最小修改　优先收缩列和单元格间距，极窄屏为表添加局部横滚容器，保留真实表及书写方向。
- 回归风险、增测与验收　320/24 无整章横滚且末列可达，复测嵌套、合并、负缩进与 RTL。

#### DJ-PARITY-007 窄屏放大后文字水印被裁切

- **P1**　影响文档 C05。范围 1 项，C05-09。
- 阅读器与验证环境　Chromium 320/24，两边共同风险。
- 现象　窄屏放大后文字水印被裁切。原稿预期　斜向半透明内部资料及第二张图片水印。
- Pandoc WASM　320/24 也有水印负坐标。docx-js　文字 Range x=-23.70、宽 366.99，容器只宽 252.81。
- 原始 XML　[C05-09](../eval-output/epub-parity-audit/source/C05/word/document.xml) <code>&lt;w:headerReference w:type=&quot;default&quot; r:id=&quot;rId12&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C05.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C05/EPUB/text/ch001.xhtml) <code>&lt;div class=&quot;docx-section&quot;&gt; &lt;div class=&quot;docx-section-watermark&quot;&gt; &lt;div class=&quot;docx-watermark docx-watermark-text&quot;&gt; &lt;span class=&quot;docx-watermark-label docx-s-a5a1f20d&quot;&gt;内部资料&lt;/span&gt; &lt;/div&gt; &lt;div class=&quot;docx-watermark-body&quot;&gt; &lt;div class=&quot;d</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C05/EPUB/Text/ch001.xhtml) <code>&lt;div class=&quot;docx-section-watermark&quot;&gt; &lt;div class=&quot;docx-watermark docx-watermark-text&quot; aria-hidden=&quot;true&quot;&gt;&lt;div class=&quot;docx-watermark-label&quot; style=&quot;color:#c0c0c0;opacity:0.5;transform:rotate(315deg);font-family:&#x27;宋体&#x27;&quot;&gt;内部资料&lt;/div&gt;&lt;/div&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C05/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C05/EPUB/Styles/styles.css)　4em、nowrap、旋转和祖先 overflow:hidden，图片水印仍存在。
- Computed Style　样本匹配元素 [354, 331]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C05-08.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C05-09.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C05-09) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C05.epub.check)
- 原因与证据边界　水印在标题前写出，自动扫描会归入前一编号 C05-08。隔离限字号后标签边界进入 90.75 至 229.23。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/shared/base-css.ts:210–238 BASE_CSS；writers/src/epub/epub-writer.ts:377–390 writeEpub。
- 最小修改　根据容器短边和字数限制字号，保留旋转、透明度及装饰层裁剪。
- 回归风险、增测与验收　四字可见，不扩大正文宽度，检查横屏、深色及图片水印。

#### DJ-PARITY-008 默认注释点击行为与选项不同

- **P1**　影响文档 C11。范围 4 项，C11-01、C11-02、C11-03、C11-04。
- 阅读器与验证环境　Chromium，Apple Books 未测试。
- 现象　默认注释点击行为与选项不同。原稿预期　引用定位对应注释并能返回。
- Pandoc WASM　启用脚本弹窗 14/14，禁脚本跳转并返回 14/14。docx-js　两种模式均跳转 notes.xhtml 并返回 14/14，没有同页预览。
- 原始 XML　[C11-01](../eval-output/epub-parity-audit/source/C11/word/document.xml) <code>&lt;w:footnoteReference w:id=&quot;2&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C11.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/text/ch001.xhtml) <code>&lt;a href=&quot;ch001.xhtml#xp-footnote-1&quot; id=&quot;xp-ref-1&quot; class=&quot;xp-note-ref&quot; aria-label=&quot;&amp;#x811A;&amp;#x6CE8;&amp;#x2460;&quot; data-xp-kind=&quot;footnote&quot; data-xp-section=&quot;1&quot; epub:type=&quot;noteref&quot; role=&quot;doc-noteref&quot;&gt;①&lt;/a&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Text/ch001.xhtml) <code>&lt;a class=&quot;footnote-ref&quot; epub:type=&quot;noteref&quot; href=&quot;notes.xhtml#fn-2&quot; id=&quot;fnref-2-1&quot; role=&quot;doc-noteref&quot;&gt;①&lt;/a&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Styles/styles.css)　WASM 有 xp-note-preview 逻辑，JS 是独立 spine 文件。
- Computed Style　样本匹配元素 [5, 3]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C11-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C11-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C11-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C11.epub.check)
- 原因与证据边界　通用 schema 为 true，SDK rich 阶段传 false，writer 分文件。只切布尔值不足以读取另一文件。未用正式引擎改动做修复后验证。
- 文件、函数与行号　sdk/src/core/pipeline.ts:208–209 runCoreReadMathStyle；writers/src/epub/epub-writer.ts:514–565 writeEpub；rich-objects/src/notes/assets.ts:134 show。
- 最小修改　保留原生 noteref 和返回锚点，明确区分原生预览与增强脚本。启用增强时按章节提供同页可访问注释。
- 回归风险、增测与验收　两模式 14/14 内容和返回均正确，另测 Apple Books 原生弹窗及无脚本回退。

#### DJ-PARITY-009 基础排版改变行距、正文宽度与颜色

- **P2**　影响文档 C01、C02、C03、C04、C05、C07、C08、C09、C10、C11、C12、C13、C14、C15、C16、C17。范围 114 项，全体 114 项。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　基础排版改变行距、正文宽度与颜色。原稿预期　保留源段落的显式设置和样式继承。
- Pandoc WASM　默认 16px 行高 22.4px，正文从 8px 起。docx-js　默认行高 28px，正文从 22.39px 起，前景 #202630。
- 原始 XML　[C02-01](../eval-output/epub-parity-audit/source/C02/word/document.xml) <code>&lt;w:p w14:paraId=&quot;0A0B9D45&quot; w14:textId=&quot;77777777&quot; w:rsidR=&quot;00EC0B61&quot; w:rsidRDefault=&quot;00E60C9A&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C02-01 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;对齐方式&lt;/w:t&gt;&lt;/w:r&gt;&lt;/w:p&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C02.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C02/EPUB/text/ch001.xhtml) <code>&lt;body epub:type=&quot;bodymatter&quot;&gt; &lt;section id=&quot;c02-段落&quot; class=&quot;level1 unnumbered&quot;&gt; &lt;h1 class=&quot;unnumbered&quot;&gt;C02-段落&lt;/h1&gt; &lt;div class=&quot;docx-para-bdr docx-s-7d4a249e&quot;&gt; &lt;p&gt;&lt;span class=&quot;docx-normalized-run docx-s-3377e5a5&quot; lang=&quot;en-US&quot;&gt;C02-01&lt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C02/EPUB/Text/ch001.xhtml) <code>&lt;body&gt; &lt;section&gt; &lt;p class=&quot;docx-sized docx-paragraph-sized docx-fmt-a52bf05f&quot;&gt;&lt;span class=&quot;docx-fmt-cabc3c1a&quot; lang=&quot;en-US&quot;&gt;C02-01 &lt;/span&gt;&lt;span class=&quot;docx-fmt-b64da48a&quot;&gt;对齐方式&lt;/span&gt;&lt;/p&gt; &lt;p class=&quot;docx-sized docx-paragraph-sized doc</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C02/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C02/EPUB/Styles/styles.css)　html 1.4 对 1.75，body 默认外边距对 padding:1.4em。影响后代、换行和页数。
- Computed Style　样本匹配元素 [5, 3]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C02-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C02-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C02-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C02.epub.check)
- 原因与证据边界　共享阅读样式引入基线差异，不能据此归因全部字号差异。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/shared/base-css.ts:5–46 BASE_CSS；ir-style/src/size/size-model.ts:88,140。
- 最小修改　给 EPUB 独立的最小基线，显式样式优先，保留自适应换行和字体回退。
- 回归风险、增测与验收　对比同段首字、行高、换行、深浅主题与放大，保留原有无横滚优势。

#### DJ-PARITY-010 未命名文档在书库同名

- **P2**　影响文档 C01、C02、C03、C04、C05、C07、C08、C09、C11、C12、C13、C14、C15、C16。范围 102 项，C01-01、C01-02、C01-03、C01-04、C01-05、C01-06、C01-07、C01-08、C01-09、C01-10、C01-11、C01-12、C01-13、C02-01、C02-02、C02-03、C02-04、C02-05、C02-06、C02-07、C02-08、C02-09、C02-10、C03-01、C03-02、C03-03、C03-04、C03-05、C04-01、C04-02、C04-03、C04-04、C04-05、C04-06、C04-07、C05-01、C05-02、C05-03、C05-04、C05-05、C05-06、C05-07、C05-08、C05-09、C05-10、C07-01、C07-02、C07-03、C07-04、C07-05、C07-06、C07-07、C07-08、C07-09、C07-10、C07-11、C08-01、C08-02、C08-03、C08-04、C08-05、C08-06、C08-07、C08-08、C08-09、C08-10、C08-11、C08-12、C09-01、C09-02、C09-03、C09-04、C11-01、C11-02、C11-03、C11-04、C12-01、C12-02、C12-03、C12-04、C12-05、C12-06、C13-01、C13-02、C13-03、C13-04、C13-05、C13-06、C14-01、C14-02、C14-03、C14-04、C14-05、C14-06、C15-01、C15-02、C15-03、C15-04、C15-05、C16-01、C16-02、C16-03。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　未命名文档在书库同名。原稿预期　14 份没有有效文档标题。
- Pandoc WASM　使用文件名作为书名。docx-js　14 本为 Untitled Document，UUID 互异。
- 原始 XML　[C01-01](../eval-output/epub-parity-audit/source/C01/word/document.xml) <code>&lt;w:p w14:paraId=&quot;62601B6A&quot; w14:textId=&quot;77777777&quot; w:rsidR=&quot;00340A82&quot; w:rsidRDefault=&quot;001026A9&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C01-01 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;中西文分设字体&lt;/w:t&gt;&lt;/w:r&gt;&lt;/w:p&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C01.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C01/EPUB/content.opf) <code>&lt;dc:title id=&quot;epub-title-1&quot;&gt;C01-字符格式&lt;/dc:title&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C01/EPUB/content.opf) <code>&lt;dc:title&gt;Untitled Document&lt;/dc:title&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C01/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C01/EPUB/Styles/styles.css)　标题页和目录标签差异，不影响正文内容。
- Computed Style　与封装、序列化或策略相关，见上文实测。。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C01-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C01-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C01-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C01.epub.check)
- 原因与证据边界　SDK 字节接口不带路径，renderDocumentToCanonical 回退固定字符串。显式 title 实验验证。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/shared/render-core.ts:122 renderDocumentToCanonical；sdk/src/core/pipeline.ts:444 convertDocxToEpub。
- 最小修改　调用方传入文件名作为最后回退，保留显式标题和源元数据优先级。
- 回归风险、增测与验收　14 本可区分，C10、C17 保持原题，检查 nav、NCX、OPF。

#### DJ-PARITY-011 水平条纹密度与边框不同

- **P2**　影响文档 C07。范围 1 项，C07-09。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　水平条纹密度与边框不同。原稿预期　Word 局部图可见蓝色水平条纹。
- Pandoc WASM　1pt / 4pt，末格左边框 none。docx-js　1px / 4px，末格四边 solid，Calibre 可见更密横线。
- 原始 XML　[C07-09](../eval-output/epub-parity-audit/source/C07/word/document.xml) <code>&lt;w:shd w:val=&quot;horzStripe&quot; w:color=&quot;9DC3E6&quot; w:fill=&quot;DEEAF6&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C07.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C07/EPUB/text/ch001.xhtml) <code>&lt;td class=&quot;docx-s-c058f0ca&quot;&gt;&lt;span class=&quot;docx-normalized-run docx-s-c296c8bf&quot;&gt;横条纹底纹&lt;/span&gt;&lt;/td&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C07/EPUB/Text/ch001.xhtml) <code>&lt;td class=&quot;docx-fmt-45dee7fb&quot;&gt;&lt;p class=&quot;docx-sized docx-paragraph-sized docx-fmt-6c1343b1&quot;&gt;&lt;span class=&quot;docx-fmt-a723b8c4&quot;&gt;横条纹底纹&lt;/span&gt;&lt;/p&gt;&lt;/td&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C07/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C07/EPUB/Styles/styles.css)　前景同为 rgb(157,195,230)，周期 5.33 对 4 CSS px。
- Computed Style　样本匹配元素 [1806, 2054]，{'line-height': ['29.8659px', '37.3324px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C07-04.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C07-09.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C07-09) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C07.epub.check)
- 原因与证据边界　新增渐变使用固定 px，注册器正则只接受这组单位。边框冲突的独立贡献待定位。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ir-style/src/layout/table-layout.ts:465–472 resolveTableLayout；ir-style/src/css/css-registry.ts:123 isValidCssDeclaration。
- 最小修改　按 Word 比例校准周期，生成器与白名单同步调整，保留纯色回退。边框按共边单独判定。
- 回归风险、增测与验收　比较 stripe0/1/2，补无渐变、主题色、双线、深色及 25% 底纹。

#### DJ-PARITY-012 注释使用废弃 ARIA 角色

- **P2**　影响文档 C11。范围 4 项，C11-01、C11-02、C11-03、C11-04。
- 阅读器与验证环境　EPUBCheck。
- 现象　注释使用废弃 ARIA 角色。原稿预期　脚注和尾注语义独立。
- Pandoc WASM　无 RSC-017。docx-js　14 条 doc-endnote 警告。
- 原始 XML　[C11-01](../eval-output/epub-parity-audit/source/C11/word/document.xml) <code>&lt;w:footnoteReference w:id=&quot;2&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C11.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/text/ch001.xhtml) <code>&lt;div class=&quot;docx-para-bdr docx-s-f9e72fa9&quot;&gt; &lt;p&gt;&lt;span class=&quot;docx-normalized-run docx-s-3377e5a5&quot; lang=&quot;en-US&quot;&gt;C11-01&lt;/span&gt; &lt;span class=&quot;docx-normalized-run docx-s-5f0a612f&quot;&gt;脚注编号格式与每页重新编号&lt;/span&gt;&lt;/p&gt; &lt;/div&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Text/notes.xhtml) <code>&lt;li epub:type=&quot;footnote&quot; id=&quot;fn-2&quot; role=&quot;doc-endnote&quot;&gt;&lt;p class=&quot;docx-sized docx-paragraph-sized docx-fmt-883a34ac&quot;&gt;&lt;span class=&quot;docx-fmt-2865c26c&quot; lang=&quot;en-US&quot;&gt; &lt;/span&gt;&lt;span class=&quot;docx-fmt-a723b8c4&quot;&gt;第一页脚注一，编号应为&lt;/span&gt;&lt;span class=</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Styles/styles.css)　标记与样式无关。
- Computed Style　与封装、序列化或策略相关，见上文实测。。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C11-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C11-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C11-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C11.epub.check)
- 原因与证据边界　serializeNotesSection 对各 li 固定使用该角色。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/shared/serializer.ts:265–285 serializeNotesSection。
- 最小修改　去掉已废弃的单项角色，保留列表语义和 epub:type，核对容器角色。
- 回归风险、增测与验收　无 RSC-017 且双向链接与读屏顺序保留。

#### DJ-PARITY-013 表头推断策略不同

- **P2**　影响文档 C03、C07、C08、C10、C12、C15、C16、C17。范围 20 项，C03-04、C07-01、C07-03、C07-04、C07-05、C07-06、C07-07、C07-08、C07-09、C07-10、C07-11、C08-04、C10-02、C10-05、C10-06、C12-04、C15-02、C16-01、C17-02、C17-03。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　表头推断策略不同。原稿预期　按真实重复表头与数据标题区分。
- Pandoc WASM　C07 使用 61 个 th，部分为首行推断。docx-js　C07 使用 6 个 th，保留显式重复表头。
- 原始 XML　[C07-01](../eval-output/epub-parity-audit/source/C07/word/document.xml) <code>&lt;w:p w14:paraId=&quot;4446FE46&quot; w14:textId=&quot;77777777&quot; w:rsidR=&quot;0092533B&quot; w:rsidRDefault=&quot;00B00157&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C07-01 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;横向与纵向合并&lt;/w:t&gt;&lt;/w:r&gt;&lt;/w:p&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C07.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C07/EPUB/text/ch001.xhtml) <code>&lt;table class=&quot;docx-table docx-s-2f8e8ab1&quot;&gt; &lt;thead&gt; &lt;tr&gt; &lt;th colspan=&quot;5&quot; class=&quot;docx-s-bee96d54&quot; style=&quot;text-align: center;&quot;&gt;&lt;span class=&quot;docx-normalized-run docx-s-c296c8bf&quot;&gt;第一行五列横向合并&lt;/span&gt;&lt;/th&gt; &lt;/tr&gt; &lt;/thead&gt; &lt;tbody&gt; &lt;tr&gt; &lt;td ro</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C07/EPUB/Text/ch001.xhtml) <code>&lt;table class=&quot;docx-fmt-28d37276&quot;&gt;&lt;tbody&gt;&lt;tr&gt;&lt;td class=&quot;docx-fmt-894f8248&quot; colspan=&quot;5&quot;&gt;&lt;p class=&quot;docx-sized docx-paragraph-sized docx-fmt-26bad2fe&quot;&gt;&lt;span class=&quot;docx-fmt-a723b8c4&quot;&gt;第一行五列横向合并&lt;/span&gt;&lt;/p&gt;&lt;/td&gt;&lt;/tr&gt;&lt;tr&gt;&lt;td class=&quot;docx-f</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C07/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C07/EPUB/Styles/styles.css)　th 默认字重、对齐、thead 跨页规则影响布局。
- Computed Style　样本匹配元素 [5, 3]，{'line-height': ['29.8659px', '37.3324px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C07-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C07-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C07-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C07.epub.check)
- 原因与证据边界　readTableBlock 以 tblHeader 建立标志，renderTable 只提升连续标志行。WASM 的首行未必都是真标题。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ooxml-reader/src/table/table-reader.ts:164,339–378 readTableBlock；writers/src/shared/render-core.ts:829–871 renderTable。
- 最小修改　保留显式表头，补有证据的表头 scope，不无条件提升首行。
- 回归风险、增测与验收　逐表判定表头角色，33 表合并与单元格顺序不变。

#### DJ-PARITY-014 强调语义与直接格式混用

- **P2**　影响文档 C01、C02、C03、C08、C10、C12、C15、C17。范围 17 项，C01-03、C02-07、C02-10、C03-03、C03-05、C08-02、C08-08、C10-01、C10-05、C10-06、C10-07、C12-02、C12-06、C15-01、C15-02、C17-02、C17-04。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　强调语义与直接格式混用。原稿预期　直接格式和语义字符样式分别检查。
- Pandoc WASM　部分使用 strong、em、u。docx-js　相应文字以带样式 span 表示。
- 原始 XML　[C03-03](../eval-output/epub-parity-audit/source/C03/word/document.xml) <code>&lt;w:p w14:paraId=&quot;283D9694&quot; w14:textId=&quot;77777777&quot; w:rsidR=&quot;00611B91&quot; w:rsidRDefault=&quot;00551EB1&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;w:pageBreakBefore/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C03-03 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;字符样式与链接样式&lt;/</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C03.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C03/EPUB/text/ch001.xhtml) <code>&lt;span class=&quot;docx-normalized-run docx-s-3377e5a5&quot; lang=&quot;en-US&quot;&gt;C03-01&lt;/span&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C03/EPUB/Text/ch001.xhtml) <code>&lt;span class=&quot;docx-fmt-cabc3c1a&quot; lang=&quot;en-US&quot;&gt;C03-01 &lt;/span&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C03/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C03/EPUB/Styles/styles.css)　字重、装饰可能通过 CSS 实现，语义差异保留。
- Computed Style　样本匹配元素 [115, 102]，{'font-size': ['47.7687px', '18.2864px'], 'line-height': ['82.7831px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C03-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C03-03.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C03-03) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C03.epub.check)
- 原因与证据边界　样式解析将粗、斜、下划线转成 CSS。原稿没有语义证据时不应盲目加 strong。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ir-style/src/index.ts:67–83 buildRunCssDeclarations；writers/src/shared/render-core.ts:286 renderInlines。
- 最小修改　仅对确认的语义字符样式输出对应标签，保留直接格式。
- 回归风险、增测与验收　读屏、禁 CSS、样式继承及直接覆盖回归。

#### DJ-PARITY-015 减号编码不同

- **P3**　影响文档 C13。范围 3 项，C13-02、C13-03、C13-04。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　减号编码不同。原稿预期　OMML 运算符需保持负号含义。
- Pandoc WASM　5 式共 6 处 U+2212。docx-js　同位置为 U+002D，未证明数学含义变化。
- 原始 XML　[C13-02](../eval-output/epub-parity-audit/source/C13/word/document.xml) <code>&lt;m:oMath&gt;&lt;m:sSup&gt;&lt;m:sSupPr&gt;&lt;m:ctrlPr&gt;&lt;w:rPr&gt;&lt;w:rFonts w:ascii=&quot;Cambria Math&quot; w:hAnsi=&quot;Cambria Math&quot;/&gt;&lt;/w:rPr&gt;&lt;/m:ctrlPr&gt;&lt;/m:sSupPr&gt;&lt;m:e&gt;&lt;m:r&gt;&lt;w:rPr&gt;&lt;w:rFonts w:ascii=&quot;Cambria Math&quot; w:hAnsi=&quot;Cambria Math&quot;/&gt;&lt;/w:rPr&gt;&lt;m:t&gt;a&lt;/m:t&gt;&lt;/m:r</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C13.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C13/EPUB/text/ch001.xhtml) <code>&lt;mo&gt;−&lt;/mo&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C13/EPUB/Text/ch001.xhtml) <code>&lt;mo&gt;-&lt;/mo&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C13/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C13/EPUB/Styles/styles.css)　MathML mo 中字体字形可能归一，不能据截图判断复制结果。
- Computed Style　样本匹配元素 [70, 83]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C13-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C13-02.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C13-02) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C13.epub.check)
- 原因与证据边界　tokenizeRunText 直接沿用源字符，注释层另序列化。未用正式引擎改动做修复后验证。
- 文件、函数与行号　math-engine/src/omml/omml-parser.ts:95–115 tokenizeRunText；math-engine/src/ast/mathml-serializer.ts:30 mathNodeToMathMl。
- 最小修改　只在运算符上下文处理，保留 mtext 内连字符。
- 回归风险、增测与验收　逐式比较复制文本、负号、分段函数和矩阵，不改公式注释用途。

#### DJ-PARITY-016 隐藏文字保留在文件内

- **P3**　影响文档 C01。范围 1 项，C01-10。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　隐藏文字保留在文件内。原稿预期　括号应紧邻。
- Pandoc WASM　省略隐藏 run。docx-js　display:none，Range 宽高为零，括号连续。
- 原始 XML　[C01-10](../eval-output/epub-parity-audit/source/C01/word/document.xml) <code>&lt;w:vanish/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C01.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C01/EPUB/text/ch001.xhtml) <code>&lt;p&gt;&lt;span class=&quot;docx-normalized-run docx-s-3ba2af0a&quot;&gt;下一句是隐藏文字，正常显示时不可见也不占位：【&lt;/span&gt;&lt;span class=&quot;docx-normalized-run docx-s-3ba2af0a&quot;&gt;】括号应紧挨在一起。&lt;/span&gt;&lt;/p&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C01/EPUB/Text/ch001.xhtml) <code>&lt;span class=&quot;docx-fmt-379eed9f&quot;&gt;这是一段隐藏文字&lt;/span&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C01/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C01/EPUB/Styles/styles.css)　显示子断言实现不同但效果等效，全文搜索与提取不等效。
- Computed Style　样本匹配元素 [356, 309]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C01-01.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C01-10.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C01-10) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C01.epub.check)
- 原因与证据边界　vanish 转为 hidden 样式，正文仍可提取。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ooxml-reader/src/styles/xml-props.ts:289；ir-style/src/resolve/style-resolver.ts:369 resolveRunPropsChain。
- 最小修改　明确导出策略，需要移除隐藏内容时在写出前处理，不以 CSS 当作脱敏。
- 回归风险、增测与验收　视觉无占位，同时核对文件字符串与检索。

#### DJ-PARITY-017 按页重启编号退化为连续

- **P3**　影响文档 C11。范围 1 项，C11-01。
- 阅读器与验证环境　共同回流限制。
- 现象　按页重启编号退化为连续。原稿预期　Word 原生 PDF 第 2 页重新从①②开始。
- Pandoc WASM　①②③④⑤。docx-js　①②③④⑤。
- 原始 XML　[C11-01](../eval-output/epub-parity-audit/source/C11/word/document.xml) <code>&lt;w:footnoteReference w:id=&quot;2&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C11.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/text/ch001.xhtml) <code>&lt;a href=&quot;ch001.xhtml#xp-footnote-1&quot; id=&quot;xp-ref-1&quot; class=&quot;xp-note-ref&quot; aria-label=&quot;&amp;#x811A;&amp;#x6CE8;&amp;#x2460;&quot; data-xp-kind=&quot;footnote&quot; data-xp-section=&quot;1&quot; epub:type=&quot;noteref&quot; role=&quot;doc-noteref&quot;&gt;①&lt;/a&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Text/ch001.xhtml) <code>&lt;a class=&quot;footnote-ref&quot; epub:type=&quot;noteref&quot; href=&quot;notes.xhtml#fn-2&quot; id=&quot;fnref-2-1&quot; role=&quot;doc-noteref&quot;&gt;①&lt;/a&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Styles/styles.css)　分节内重排时无稳定物理页。
- Computed Style　样本匹配元素 [5, 3]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C11-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C11-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C11-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C11.epub.check)
- 原因与证据边界　两边均按节处理 eachPage，不能将回流页映射为原稿页。未用正式引擎改动做修复后验证。
- 文件、函数与行号　rich-objects/src/notes/notes-processor.ts:113–169 processNotes；filters/lib/notes.lua:90。
- 最小修改　保留连续回退并显式提示策略，不假设读者分页。
- 回归风险、增测与验收　检查明确分页与自动分页、节内不重复 ID、跨节正确重启。

#### DJ-PARITY-018 图表调试属性触发内部校验

- **P3**　影响文档 C09。范围 4 项，C09-01、C09-02、C09-03、C09-04。
- 阅读器与验证环境　仅 WASM 的内部策略差异。
- 现象　图表调试属性触发内部校验。原稿预期　7 幅图表。
- Pandoc WASM　data-docx-chart-id 导致 EPUB_DEBUG，外检通过。docx-js　没有这项错误。
- 原始 XML　[C09-01](../eval-output/epub-parity-audit/source/C09/word/document.xml) <code>&lt;c:chart r:id=&quot;rId4&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C09.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C09/EPUB/text/ch001.xhtml) <code>&lt;svg class=&quot;docx-drawing-svg docx-chart-svg&quot; data-docx-chart-id=&quot;d1&quot; viewBox=&quot;0 0 425.197 204.094&quot; style=&quot;width:425.197pt;height:auto;max-width:100%;display:inline-block;vertical-align:middle;&quot;&gt;&lt;rect x=&quot;0.5&quot; y=&quot;0.5&quot; width=&quot;424.197</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C09/EPUB/Text/ch001.xhtml) <code>&lt;svg class=&quot;docx-drawing-svg docx-chart-svg docx-cht-s-8eec115e&quot; data-chart-id=&quot;d_1&quot; height=&quot;204.094pt&quot; viewBox=&quot;0 0 425.197 204.094&quot; width=&quot;425.197pt&quot;&gt;&lt;rect fill=&quot;#FFFFFF&quot; height=&quot;203.094&quot; stroke=&quot;#D9D9D9&quot; stroke-width=&quot;0.75&quot; wid</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C09/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C09/EPUB/Styles/styles.css)　7 个 SVG 内部图元一致。
- Computed Style　与封装、序列化或策略相关，见上文实测。。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C09-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C09-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C09-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C09.epub.check)
- 原因与证据边界　SDK 采用项目专属属性禁令，不代表 EPUB 规范错误。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/epub/validate-epub.ts:164–167 validateEpub；filters/docx-style.lua:1223。
- 最小修改　区分工程策略与 EPUBCheck，WASM 在发布前移除无用途跟踪属性。
- 回归风险、增测与验收　保证七图几何不变，单列策略诊断。

#### DJ-PARITY-019 节末尾注被统一移到书末

- **P1**　影响文档 C11。范围 1 项，C11-03。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　节末尾注被统一移到书末。原稿预期　endnotePr pos=sectEnd，前两条应在下一节前。
- Pandoc WASM　进入下一节时 flush，节末有 i、ii。docx-js　IR 仍含 sectEnd，前两条与第三条同在 notes.xhtml，跳转正确，位置不同。
- 原始 XML　[C11-03](../eval-output/epub-parity-audit/source/C11/word/document.xml) <code>&lt;w:endnoteReference w:id=&quot;1&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C11.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/text/ch001.xhtml) <code>&lt;a href=&quot;ch001.xhtml#xp-endnote-8&quot; id=&quot;xp-ref-8&quot; class=&quot;xp-note-ref xp-roman&quot; aria-label=&quot;&amp;#x5C3E;&amp;#x6CE8;i&quot; data-xp-kind=&quot;endnote&quot; data-xp-section=&quot;3&quot; epub:type=&quot;noteref&quot; role=&quot;doc-noteref&quot;&gt;i&lt;/a&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Text/ch001.xhtml) <code>&lt;a class=&quot;endnote-ref&quot; epub:type=&quot;noteref&quot; href=&quot;notes.xhtml#en-1&quot; id=&quot;enref-1-1&quot; role=&quot;doc-noteref&quot;&gt;i&lt;/a&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Styles/styles.css)　位置由 spine 顺序决定。
- Computed Style　与封装、序列化或策略相关，见上文实测。。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C11-04.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C11-03.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C11-03) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C11.epub.check)
- 原因与证据边界　splitCanonicalIntoChapters 对所有注释注册同一个文件，writer 统一写出，丢失节末布局意图。未用正式引擎改动做修复后验证。
- 文件、函数与行号　writers/src/epub/chapter-splitter.ts:244–260 splitCanonicalIntoChapters；writers/src/epub/epub-writer.ts:514 writeEpub；filters/lib/notes.lua:56–74。
- 最小修改　按节汇总 sectEnd，文末仅收 docEnd，复用锚点映射。
- 回归风险、增测与验收　前两条在 C11-04 前，第三条在文末，14 条无重复可返回。

#### DJ-PARITY-020 接受整行删除后仍保留空行

- **P1**　影响文档 C12。范围 1 项，C12-04。
- 阅读器与验证环境　两套引擎共同，XHTML 与 Chromium。
- 现象　接受整行删除后仍保留空行。原稿预期　第三行 trPr/del，内容为作废项目、3、整行删除。接受后应去掉该行。
- Pandoc WASM　保留三格空行。docx-js　保留三格空行，IR 行数同为四行。
- 原始 XML　[C12-04](../eval-output/epub-parity-audit/source/C12/word/document.xml) <code>&lt;w:del w:id=&quot;25&quot; w:author=&quot;&amp;#x5BA1;&amp;#x9605;&amp;#x8005;&amp;#x4E59;&quot; w:date=&quot;2026-03-03T14:40:00Z&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C12.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C12/EPUB/text/ch001.xhtml) <code>&lt;tr&gt; &lt;td class=&quot;docx-s-d255645d&quot;/&gt; &lt;td class=&quot;docx-s-917764df&quot;/&gt; &lt;td class=&quot;docx-s-917764df&quot;/&gt; &lt;/tr&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C12/EPUB/Text/ch001.xhtml) <code>&lt;tr&gt;&lt;td class=&quot;docx-fmt-464af09a&quot;&gt;&lt;p class=&quot;docx-fmt-7fd63f10&quot;/&gt;&lt;/td&gt;&lt;td class=&quot;docx-fmt-464af09a&quot;&gt;&lt;p class=&quot;docx-fmt-7fd63f10&quot;/&gt;&lt;/td&gt;&lt;td class=&quot;docx-fmt-464af09a&quot;&gt;&lt;p class=&quot;docx-fmt-7fd63f10&quot;/&gt;&lt;/td&gt;&lt;/tr&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C12/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C12/EPUB/Styles/styles.css)　空行仍参与表格边框和布局。
- Computed Style　与封装、序列化或策略相关，见上文实测。。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C12-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C12-04.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C12-04) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C12.epub.check)
- 原因与证据边界　collectWrappedChildren 处理外层修订，直接 tr 的行属性另存，没有按 trPr/del 剔除。Word 修订视图和接受模式需区分。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ooxml-reader/src/table/table-reader.ts:269–302 collectWrappedChildren/readTableBlock。
- 最小修改　组装合并网格前按 accept/reject 过滤相应行，all 保留修订。不要删除普通空行。
- 回归风险、增测与验收　接受后 3 行，拒绝后保留作废行，复测合并和嵌套。

#### DJ-PARITY-021 WASM 在 Books 同时出现两层脚注

- **P1**　影响文档 C11。范围 1 项，C11-01。
- 阅读器与验证环境　Apple Books 7.6，仅 WASM。
- 现象　WASM 在 Books 同时出现两层脚注。原稿预期　一次点击只需一份注释。
- Pandoc WASM　原生气泡和 xp-preview 同时出现。docx-js　只出现一层原生注释，正文可见。
- 原始 XML　[C11-01](../eval-output/epub-parity-audit/source/C11/word/document.xml) <code>&lt;w:p w14:paraId=&quot;3B227C7C&quot; w14:textId=&quot;77777777&quot; w:rsidR=&quot;00FB3E9D&quot; w:rsidRDefault=&quot;00026D3F&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C11-01 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;脚注编号格式与每页重新编号&lt;/w:t&gt;&lt;/w:r&gt;&lt;/w:p&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C11.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/text/ch001.xhtml) <code>&lt;a href=&quot;ch001.xhtml#xp-footnote-1&quot; id=&quot;xp-ref-1&quot; class=&quot;xp-note-ref&quot; aria-label=&quot;&amp;#x811A;&amp;#x6CE8;&amp;#x2460;&quot; data-xp-kind=&quot;footnote&quot; data-xp-section=&quot;1&quot; epub:type=&quot;noteref&quot; role=&quot;doc-noteref&quot;&gt;①&lt;/a&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Text/ch001.xhtml) <code>&lt;a class=&quot;footnote-ref&quot; epub:type=&quot;noteref&quot; href=&quot;notes.xhtml#fn-2&quot; id=&quot;fnref-2-1&quot; role=&quot;doc-noteref&quot;&gt;①&lt;/a&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C11/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C11/EPUB/Styles/styles.css)　见 screenshots/books-interaction 两个 C11-click.png。
- Computed Style　样本匹配元素 [5, 3]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C11-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C11-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C11-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C11.epub.check)
- 原因与证据边界　WASM 在支持原生注释的阅读器仍对 xp-note-ref 绑定增强脚本。只验证了第一处触发，不外推全部交互。未用正式引擎改动做修复后验证。
- 文件、函数与行号　filters/notes.js:54,86–98 show；filters/docx-style.lua:1796；docx-js sdk/src/core/pipeline.ts:209。
- 最小修改　保留 JS 当前原生路径，WASM 将阅读器增强做成显式配置，避免默认争抢同一点击。
- 回归风险、增测与验收　Apple Books 实点仅见一层，关闭回原位，禁脚本链接照常工作。

#### DJ-PARITY-022 回流目录省略原页码

- **P3**　影响文档 C10。范围 1 项，C10-01。
- 阅读器与验证环境　共同回流策略，Books、Chromium。
- 现象　回流目录省略原页码。原稿预期　原稿六个 PAGEREF 缓存为 1、1、1、1、2、2。
- Pandoc WASM　目录保留六个链接，不印原页码。docx-js　同样省略缓存页码，缩进保留。
- 原始 XML　[C10-01](../eval-output/epub-parity-audit/source/C10/word/document.xml) <code>&lt;w:p w:rsidR=&quot;007319CB&quot; w:rsidRDefault=&quot;006E1A88&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C10-01 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;目录&lt;/w:t&gt;&lt;/w:r&gt;&lt;/w:p&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C10.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C10/EPUB/text/ch001.xhtml) <code>&lt;a href=&quot;ch002.xhtml#&amp;#x6982;&amp;#x8FF0;&quot;&gt;&lt;span class=&quot;docx-normalized-run docx-s-4369341f&quot;&gt;1&lt;/span&gt; &lt;span class=&quot;docx-normalized-run docx-s-6fdec3c3&quot;&gt;概述&lt;/span&gt;&lt;/a&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C10/EPUB/Text/ch001.xhtml) <code>&lt;a href=&quot;ch002.xhtml#_Toc190000001&quot;&gt;&lt;span class=&quot;docx-fmt-86dcf5e2&quot; lang=&quot;en-US&quot;&gt;1 &lt;/span&gt;&lt;span class=&quot;docx-fmt-00fe36aa&quot;&gt;概述&lt;/span&gt;&lt;/a&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C10/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C10/EPUB/Styles/styles.css)　正文 TOC 没有原稿页码引导行，不等于索引引导符失败。
- Computed Style　样本匹配元素 [5, 3]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C10-00.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C10-01.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C10-01) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C10.epub.check)
- 原因与证据边界　unwrapTocInlines 在 reflow 下主动跳过页码，原纸页与阅读器页不等价。未用正式引擎改动做修复后验证。
- 文件、函数与行号　rich-objects/src/fields/fields-processor.ts:289–309,502–507 unwrapTocInlines/processFields；filters/lib/fields.lua:370。
- 最小修改　保留回流默认，若支持源页模式须标注原稿页码并防止嵌套链接。
- 回归风险、增测与验收　六个标题跳转有效，显式原页模式与默认模式分别验证。

#### DJ-PARITY-023 艺术字弧线与波形字距差异

- **P2**　影响文档 C08。范围 1 项，C08-10。
- 阅读器与验证环境　Chromium，Calibre 另见截图。
- 现象　艺术字弧线与波形字距差异。原稿预期　曲线上的文字完整、可读。
- Pandoc WASM　波形文字较紧凑。docx-js　波形各字拉开，弧形字距较紧，字符未丢失。
- 原始 XML　[C08-10](../eval-output/epub-parity-audit/source/C08/word/document.xml) <code>&lt;w:p w14:paraId=&quot;3D48A4B0&quot; w14:textId=&quot;77777777&quot; w:rsidR=&quot;00D603D5&quot; w:rsidRDefault=&quot;000442FC&quot;&gt;&lt;w:pPr&gt;&lt;w:pStyle w:val=&quot;ProbeTitle&quot;/&gt;&lt;w:pageBreakBefore/&gt;&lt;/w:pPr&gt;&lt;w:r&gt;&lt;w:t xml:space=&quot;preserve&quot;&gt;C08-10 &lt;/w:t&gt;&lt;/w:r&gt;&lt;w:r&gt;&lt;w:t&gt;艺术字&lt;/w:t&gt;&lt;/</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C08.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C08/EPUB/text/ch001.xhtml) <code>&lt;svg class=&quot;docx-drawing-svg&quot; viewBox=&quot;-12 -12 307.465 92.031&quot; style=&quot;width:307.465pt;height:auto;max-width:100%;display:block;margin:4pt auto;&quot;&gt;&lt;defs&gt;&lt;filter id=&quot;d45-shdw-1&quot; x=&quot;-35%&quot; y=&quot;-35%&quot; width=&quot;170%&quot; height=&quot;170%&quot;&gt;&lt;feDropSha</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C08/EPUB/Text/ch001.xhtml) <code>&lt;svg class=&quot;docx-drawing-svg docx-wordart-svg docx-drw-s-75cd7398&quot; height=&quot;92.031pt&quot; viewBox=&quot;-12 -12 307.465 92.031&quot; width=&quot;307.465pt&quot;&gt;&lt;text dominant-baseline=&quot;central&quot; fill=&quot;#2E75B6&quot; font-family=&quot;&#x27;Arial Black&#x27;, &#x27;PingFang SC&#x27;, &#x27;H</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C08/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C08/EPUB/Styles/styles.css)　对比两边 SVG text 变换与字体，旋转包围盒相交不等于遮挡。
- Computed Style　样本匹配元素 [433, 383]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C08-04.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C08-10.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C08-10) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C08.epub.check)
- 原因与证据边界　JS 按字符位置与旋转拟合，字体实际度量和曲线算法的贡献未分离。未用正式引擎改动做修复后验证。
- 文件、函数与行号　rich-objects/src/drawings/svg-renderer.ts:785,841–880 renderWordArtSvg；rich-objects/src/drawings/drawing-processor.ts:965。
- 最小修改　先在相同字体与 viewBox 下量化基线和相邻字距，再校准步长，不栅格化。
- 回归风险、增测与验收　原文可提取，三种艺术字在两种宽度及 Books 不碰字。

#### DJ-PARITY-024 VML 预览尺寸丢失后强制 4:3

- **P1**　影响文档 C13、C15。范围 2 项，C13-06、C15-04。
- 阅读器与验证环境　Chromium、Apple Books，Calibre 见截图。
- 现象　VML 预览尺寸丢失后强制 4:3。原稿预期　v:shape 分别为 120×32pt 和 270×90pt。
- Pandoc WASM　按原图 240×64px 和 361×121px 显示，未完全遵循源尺寸。docx-js　两个 img 同为 133.33×99.98px。Chromium 变形，Books 明显偏小，Excel 数字难读。
- 原始 XML　[C13-06](../eval-output/epub-parity-audit/source/C13/word/document.xml) <code>&lt;v:shape id=&quot;_x0000_i1025&quot; type=&quot;#_x0000_t75&quot; alt=&quot;&quot; style=&quot;width:120pt;height:32pt;mso-width-percent:0;mso-height-percent:0;mso-width-percent:0;mso-height-percent:0&quot;&gt;&lt;v:imagedata r:id=&quot;rId4&quot; o:title=&quot;&quot;/&gt;&lt;/v:shape&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C13.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C13/EPUB/text/ch001.xhtml) <code>&lt;img src=&quot;../media/file0.png&quot; alt=&quot;&quot;/&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C13/EPUB/Text/ch001.xhtml) <code>&lt;img alt=&quot;&quot; class=&quot;docx-drw-s-643412ac&quot; src=&quot;../Media/media_1.png&quot;/&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C13/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C13/EPUB/Styles/styles.css)　相同 docx-drw-s-643412ac，width:100pt，aspect-ratio:100/75，object-fit:fill。
- Computed Style　样本匹配元素 [391, 408]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C13-01.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C13-06.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C13-06) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C13.epub.check)
- 原因与证据边界　readPictOrObjectElement 提前返回 mediaId，丢掉 shape.style。processPictureInline 缺尺寸回退 100×75pt。隔离恢复后得到 160×42.66 和 360×120px。未用正式引擎改动做修复后验证。
- 文件、函数与行号　ooxml-reader/src/body/body-reader.ts:587,651–654 readPictOrObjectElement；rich-objects/src/drawings/drawing-processor.ts:331–345,384–387 processPictureInline。
- 最小修改　读取 VML 外框给 IR，缺单边按像素比例推导，尺寸全缺时采用固有比例；保留 max-width。
- 回归风险、增测与验收　对照 experiment/preview.json，比例误差小于 1%，图片仍可完整缩小，不回退为固定 4:3。

#### DJ-PARITY-025 WASM 丢弃顶部裁剪参数

- **P1**　影响文档 C08。范围 1 项，C08-04。
- 阅读器与验证环境　WASM 问题，Chromium 与 Books。
- 现象　WASM 丢弃顶部裁剪参数。原稿预期　左 10%、上 10%、右 25%、下 5%。
- Pandoc WASM　源 AST t=10000，规范化图片 top:0%，height:105.263%。docx-js　top:-11.765%，height:117.647%，与原稿可见高度 85% 匹配。
- 原始 XML　[C08-04](../eval-output/epub-parity-audit/source/C08/word/document.xml) <code>&lt;a:srcRect l=&quot;10000&quot; t=&quot;10000&quot; r=&quot;25000&quot; b=&quot;5000&quot;/&gt;</code>。[SDK IR](../eval-output/epub-parity-audit/docx-js/reports/C08.json)。
- Pandoc 输出　[pandoc-wasm](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C08/EPUB/text/ch001.xhtml) <code>&lt;img src=&quot;../media/file3.png&quot; style=&quot;position:absolute;left:-15.385%;top:0%;width:153.846%;height:105.263%;max-width:none;margin:0;&quot; alt=&quot;&quot;/&gt;</code>
- docx-js 输出　[docx-js](../eval-output/epub-parity-audit/docx-js/extracted/C08/EPUB/Text/ch001.xhtml) <code>&lt;img alt=&quot;&amp;#x88C1;&amp;#x526A;&quot; class=&quot;docx-drw-s-8b54f808&quot; src=&quot;../Media/media_4.png&quot;/&gt;</code>
- [Pandoc CSS](../eval-output/epub-parity-audit/pandoc-wasm/extracted/C08/EPUB/styles/stylesheet1.css) 与 [JS CSS](../eval-output/epub-parity-audit/docx-js/extracted/C08/EPUB/Styles/styles.css)　720px 内层图片高 101.44 对 113.36，裁剪框另计。
- Computed Style　样本匹配元素 [129, 105]，{'line-height': ['25.601px', '32.0012px']}。匹配行号为各自 body 与其后代按文档顺序从 0 排列的序号，受父元素影响的差异不自动认定为根因。
- 实际截图　[Word](../eval-output/epub-parity-audit/screenshots/word/C08-02.png) · [Chromium 双图](../eval-output/epub-parity-audit/comparisons/visual/720-16-light/C08-04.png) · [多阅读器](../eval-output/epub-parity-audit/index.html#C08-04) · [外检](../eval-output/epub-parity-audit/docx-js/reports/C08.epub.check)
- 原因与证据边界　parseSrcRect 成功，M.to_plain 全局跳过 t，render_picture_image 缺参按 0 计算。源与规范化 AST 已复核，未改 Lua 回编。未用正式引擎改动做修复后验证。
- 文件、函数与行号　upstream@df732b1c StyleData.hs:2324 parseSrcRect；filters/lib/schema.lua:14–21,202–207 M.to_plain；filters/lib/drawing.lua:1192–1209 render_picture_image。
- 最小修改　只在协议数据字段保留真实 t，避免与 AST 类型标记混淆。保留 JS 当前逻辑。
- 回归风险、增测与验收　比对 source.json、normalized.json 和四角裁剪标识，测试上边独立裁剪与旋转叠加。

