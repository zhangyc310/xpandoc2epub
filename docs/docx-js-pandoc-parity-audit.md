# DOCX → EPUB 双引擎一致性验收

2026-12-24 · 本机当前工作区 · 默认组 16 对，独立参数组 16 本

**结论：暂不能全面替代。** 两边均能转换全部输入，Apple Books 和 Calibre 也能打开全部默认书。docx-js 的 16 本默认书全部未通过 EPUBCheck。原稿中的数字、数学内容与图表未发现已证实的 P0 错误，但存在读者能看到的遮挡、预览比例错误、节末尾注搬移、整行删除残留等。尚不能证明每一字符和对象都无损。WASM 也有独立缺陷，不宜照搬。

[交互对照](../eval-output/epub-parity-audit/index.html) · [逐项清单](docx-js-pandoc-parity-checklist.md) · [CSS 专项](docx-js-pandoc-css-diff.md) · [25 个问题及方案](docx-js-pandoc-parity-solutions.md) · [机器统计](../eval-output/epub-parity-audit/coverage.json)

## 基线与复现

- 根仓库 HEAD 为 4c5384bb384a2caf979e615aead4a6a33b70d0f5。开始时索引无差异。已有 6 个跟踪文件修改，71 行新增、17 行删除，涉及 CSS 注册、表格布局、绘图、基础样式及两份测试。未跟踪资料见 [原状态](../eval-output/epub-parity-audit/manifest/status)，[原补丁](../eval-output/epub-parity-audit/manifest/pre.diff)。本轮未改引擎、网站、原稿、旧 EPUB 或历史报告，未暂存、提交、推送或部署。
- macOS 15.7.3 (24G419)，Word 16.118，Apple Books 7.6，Calibre E-book Viewer 9.14.0，Chrome 159.0.8154.113。Node 25.1.0，Python 3.10.4，Playwright 1.25.0，lxml 4.9.1，Pillow 9.3.0，OpenJDK 23.0.2。截图使用 macOS 窗口捕获，识别用 Vision，PDF 页面由 Word 导出后单独渲染。其他已装阅读器未纳入。
- Pandoc 3.13，基础 30b135468435dc4fbccfc2694508fa8e3e9ddc33，补丁构建 df732b1c510df80a98ba277122aac276e9d67547。dist/pandoc.wasm SHA-256 为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351，dist/manifest.json 为 59b1e0ae1606132718c90d8fe9bac69edc1d6220e8a868230a99de911eab49f3。未调用原生 Pandoc。upstream 工作区 HEAD 61661376fe2cbe70247d40245ee743682419c53b 与构建不同，选取的 Docx 与 EPUB 路径有 15/22 份当前文件哈希不匹配。按记录的提交读取则 22/22 匹配，补丁 20/20 匹配。
- @docx-js/sdk 0.1.0。在本轮 build 副本执行 npm run build，使用现有 sites-docx 的构建工具。入口 index.bundle.js SHA-256 为 32cc2282e63f5d9c412810f370e6e30fd702946580bf6066d2347eb97bc85093，原包与重建包及 bundle-chunks 一致。调用重建的 convertDocxToEpub(bytes)，不传 options。通用 DEFAULT_CONVERT_OPTIONS 写 academic/root-rem，实际 EPUB 入口使用 epub-reflow/container-em。WASM 以 node packages/cli/pandoc-plus.mjs 输入 --engine=wasm -o 输出 --report=路径 启动，自动选 epub，亦为 container-em。都是来源字体与颜色、相对字号、自动基准、接受修订、回流域、中文输出、未嵌入字体。SDK 默认图片压缩选项开启，但实际图片像素逐份核对。无可对齐的外部字体、CSL 或用户资源。
- 另给 SDK 传入文件名书名和 container-em。14 本由 Untitled Document 变为文件名。C10/C17 有原题，先记录强制文件名结果，再按原题复跑，两本与其默认版二进制相同。对齐组 320/720 两字号浅色 104 张章节图有 103 张与默认 JS PNG 字节相同，720/24 的 C08 有像素差异，未证明由书名引起。全部对齐包仍报错。未靠关闭功能取得一致。
- 默认 WASM 报告命名为 Cxx.json，共享目录中的 source.json 等伴随文件只对应最后一次写入。另用独立目录补跑全部 [三阶段 AST](../eval-output/epub-parity-audit/pandoc-wasm/trace/)。逐成员比较 OPF、NCX 字节变化，C11 正文仅属性序列化顺序不同，C14N 相等，其余正文均字节相同。主结果、截图和外检以默认组为准。Calibre 初次试读写入 C01 测试本书签，已重新生成并复核，后续使用隔离配置及副本。没有把试读文件作为最终 EPUB。
- 完整 [清单](../eval-output/epub-parity-audit/manifest.json) 含输入、输出、源码、配置、构建与工具哈希。外检路径 ~/.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar，下载包和 jar SHA-256 均通过 AGENTS 锁定值校验，使用临时环境变量 EPUBCHECK_JAR。没有更改 Java 或系统设置。

## 范围与统计口径

|指标|实测与分母|
|---|---|
|真实输入 / 默认转换|16/16，两个引擎各 16/16，未发现 C06|
|编号提取|114 个唯一编号。每项保留名称、条件、原始段落与节点路径；未编号内容随所在段或独立部件存档|
|内容、XHTML、CSS 对比|各 114/114。配对不代表符合判定条件|
|默认 Chromium|WASM 42 × 24 = 1,008，JS 43 × 24 = 1,032。六宽 320、390、720、768、1024、1440 × 16/24px × 浅/深。另存对齐组 172 张|
|逐项双图与差异图|各 2,736 张，114 × 24。按标题坐标截取原图，同项跨章纵向拼接，用白色补齐，不作拉伸。裁切索引见 visual-diff.json|
|Word|16 份，80% 打印布局滚屏窗口 103 帧，包括停屏校验。另有 16 份 Word 原生 PDF 共 135 页，全部渲染。114/114 均有窗口及 PDF 定位|
|Apple Books|32/32 默认书，261 张翻页窗口截图，两边 114/114 均定位。重复末屏计入文件数。另存 C10、C11 交互截图|
|Calibre|32/32，403 张翻页窗口截图，114/114 双侧定位。首轮未走完的 3 本已重拍，旧帧不计入|
|整体项目结论|完全通过 0，整项实现不同但效果等效 0，部分通过 105，不通过 8，未测试 0，无法判定 1。分母 114，项目整体通过率 0/114，不是每项功能皆失败|
|内容子判定|通过 9，部分通过 102，不通过 2，无法判定 1。仅对受核验内容作判定，未建立可信逐字符完整率，不将 9/114 解读为内容保留率|
|严格结构与像素|按子项连续标签序列完全相同 0/114，720/16 浅色双图零灰度差 0/114。仅用于筛查，包装和空白会影响统计。全条件、全阅读器视觉完全一致尚未确认任何整项|
|独立问题与关联面|P0 0/0，P1 13/114，P2 7/114，P3 5/10。斜线后为该级关联的去重编号数，整书导航与基础样式影响全体，不能相加为失败数|

不通过项为 C01-06、C02-05、C05-09、C07-06、C11-03、C12-04、C13-06、C15-04。C15-05 原稿明确没有嵌入字体，目标无法判定。各部分通过项仅表示至少一层得到正面证据，其他层有差异或尚待复核。书级封装门槛独立于段落结论。

## 规范与资源

ZIP CRC、mimetype 首条且存储、XML 解析、OPF、spine、manifest、内链、锚点、媒体和 MathML/SVG 属性均检查。未发现失效的正文资源路径、断锚或默认矩阵内 img 解码失败。未引用候选需排除由 OPF 属性或 spine toc 指定的 nav、NCX。内置 validateEpub 对 JS 16/16 报通过，WASM 15/16，WASM C09 被内部 data-docx-* 策略拦下，外检合法。

|EPUBCheck 5.3.0|通过|错误|
|---|---|---|
|默认 WASM|16/16|无|
|默认 docx-js|0/16|16 条 RSC-011、59 条 RSC-005、8 条 CSS-001。另有 14 条 RSC-017 警告|
|参数对齐 JS|0/16|仍未通过|
|独立实验副本|16/16|仅验证包与样式规则的归因，未改源、未重新做读者验收|

SDK 默认报告 warnings 为空，WASM diagnostics 有 80 条 FONT_FILE_UNVERIFIED，CLI 另有翻译提示。没有警告不能排除外检错误或呈现问题。详见 [外检退出码](../eval-output/epub-parity-audit/manifest/check.log)、[实验记录](../eval-output/epub-parity-audit/manifest/experiment.log)、[包内引用](../eval-output/epub-parity-audit/packages.json)。

## 逐类证据与结论

1. **正文**　按 spine 提取，保留原始块、实体解码文字与原稿候选显示流。OOXML 将指令、缓存、删除、隐藏、Choice 与后备分离；保留所有部件以补查脚注、批注、页眉页脚。差异数组记录两侧偏移、删除、插入、替换与疑似移动或重复。未全局清空白。105/114 项的两个正文候选流只有空白类差异，包括编号后的两个空格与一个空格，仍需结合 white-space 判断。其余 9 项涉及 C01-10 的隐藏字、C02-05 引导线、C11 四项的独立注释文件及 C13 三项的减号。JS 对 Word 候选流精确相同 77/114，WASM 0/114，受编号空格影响，不能据此比较质量。C08 文本框、SVG 文字和 C14 拼音的原稿顺序与 DOM 提取不同，单独核对。C01-10 隐藏内容仍能从 JS 文件提取，显示时为零占位。C12 的插入、删除句子按接受模式输出周四及一天，第三行 trPr/del 却保留空行。C12 批注在 JS IR 可见，原批注回复没有随默认正文展开，不能视为完整审阅档案。
2. **段落与列表**　C01-06 的 Scale 被中文遮挡，Books 也可见。C02-05 小数点横坐标实测偏差达 16px。C03、C04 需分辨直接格式与强调语义。两边 C04 有 51 个 li、两枚图片项目符号，320/16、320/24、720/16 JS 文本最左分别 22.39、33.59、22.39px。未复现历史首标越界。部分 h1 差异来自 WASM 附加文档标题。细节见 CSS 报告。
3. **分节及表格**　C05 原生 PDF 有 17 页，含原稿奇偶分节产生的空页。不能把固定纸张、网格、行号、装订线、页边框、垂直对齐或栏数等同于 EPUB 分页。Apple Books 两边文字和图片水印都在，但位置与原稿不同。320/24 的水印有负坐标及裁切。33 张表中 C07 占 20。按行逐格比对两边文字和 colspan/rowspan，忽略单元格序列化换行的辅助对照 33/33 相同，原始换行差仍存档。表头、共边、嵌套、单元格高度并不相同。C07-09 在 Apple Books 和 Calibre 都显示双色水平线，JS 更密。Books C07 保留 11 对 18 帧，含重复末帧，不能直接当页数。
4. **图片与绘图**　9 份原稿栅格资源按文档去重比对均有相同 RGBA 像素。C08 两边均有 18 img、25 SVG。JS 为 15 个 img 保留非空 alt，WASM 此处均空。C08-04 四边裁剪 JS 与源值匹配，WASM 顶部 10% 丢失，WASM 转图的旋转对象在 Books 中更挤。SmartArt 的需求、设计、实现和组合文字、流程文字均出现。艺术字曲线、浮动文本框及定位不完全一致。C13、C15 仅有预览图，无真实可编辑 OLE；JS 丢失 VML 尺寸导致预览框被统一成 4:3，保留像素不等于显示正确。
5. **图表**　C09 七图内部 SVG 图元、标签、颜色、轴及 viewBox 逐一一致。以 OOXML 系列缓存和坐标轴反推柱高、堆积宽、两条折线、组合图双轴、扇区、散点和拟合曲线终点，最大残差小于 0.001 SVG 单位或百分比点。散点拟合取三次曲线终点，未误用控制点。外层留白、字号和翻页有差异。未对嵌入工作簿做公式重算。
6. **域和注释**　C10 三个外链目标相同，未访问外站。计算缓存含 17、75.03、2350、783.33。TOC 六个固定页码在回流模式被主动省略。Chromium 可见 nav 点击 WASM 39、JS 35，隐藏 landmarks 16 与 32 次点击超时，仅作静态核对。C10 内链两边均 23/23 跳转。11 条脚注与 3 条尾注均能唯一对应原文。禁脚本两边 14/14 跳转返回，启用脚本 JS 14/14 跳转返回，WASM 14/14 预览弹层。JS 使用 notes.xhtml，sectEnd 位置未保留。两边每页编号都变成按节连续，原稿第 2 页重新从①开始。
7. **公式及中文**　18 个 OMML 均有 MathML，7 对在剥离 annotation 和单子包装后规范树一致，6 对记号相同但树有差异，5 对有 6 处减号编码差。没有证实运算关系改变，仍保留逐式复核。C13-02 编号与公式均可见，间距不同。C14 有 11 对 ruby，含饕餮整体标注，EQ 圈内 12甲乙丙丁、3优急秘 均见。上下排、合并字符与竖排需查读者截图。C15 控件以静态值为主。C16 有 RTL 与多脚本回退，额外 CSS 禁用声明不应通过关闭方向功能解决。C17 文档元数据保留部分原值，Word 只读保护、兼容模式与自定义属性不能据题名正确就判为完整移植。
8. **真实阅读器**　经授权将 32 本导入 Apple Books，可能同步，未删除书库、历史、个人设置或导入本。逐本取实际路径、SHA-256、独立 UUID 与窗口记录，32 个 UUID 唯一，14 本 JS 书名相同，以新窗口、各编号内容和样式交叉核对。未从 Books 内部库反查 UUID。1024×768 窗口、2048×1536 捕获、浅底双页翻页，保持现有设置且不调亮度、字体、字号或行距，未能枚举全部内部偏好。Calibre 窗口截屏 996×1344，隔离默认配置。两边 C10 从索引通过目录点 1.2.1 均到适用对象。C11 第一处点击，两边显示对应首注；WASM 叠加原生和脚本两个弹层，JS 单一原生弹层。点外部能关闭，JS 气泡内返回箭头未确认独立执行。详见 [实拍](../eval-output/epub-parity-audit/screenshots/books-interaction/)。同一位置实测不能推广所有链接。

## 分项结果表

|独立问题|级别|关联编号数|现象|
|---|---|---:|---|
|DJ-PARITY-001|P1|114|landmarks 指回非 spine 的导航文件|
|DJ-PARITY-002|P1|30|嵌套 NCX 覆盖父节点序号|
|DJ-PARITY-003|P1|3|RTL 在 EPUB 样式表写出 direction|
|DJ-PARITY-004|P1|1|分脚本缩放互相遮挡|
|DJ-PARITY-005|P1|1|十进制制表位退化成右对齐|
|DJ-PARITY-006|P1|1|竖排单元格撑宽整章|
|DJ-PARITY-007|P1|1|窄屏放大后文字水印被裁切|
|DJ-PARITY-008|P1|4|默认注释点击行为与选项不同|
|DJ-PARITY-009|P2|114|基础排版改变行距、正文宽度与颜色|
|DJ-PARITY-010|P2|102|未命名文档在书库同名|
|DJ-PARITY-011|P2|1|水平条纹密度与边框不同|
|DJ-PARITY-012|P2|4|注释使用废弃 ARIA 角色|
|DJ-PARITY-013|P2|20|表头推断策略不同|
|DJ-PARITY-014|P2|17|强调语义与直接格式混用|
|DJ-PARITY-015|P3|3|减号编码不同|
|DJ-PARITY-016|P3|1|隐藏文字保留在文件内|
|DJ-PARITY-017|P3|1|按页重启编号退化为连续|
|DJ-PARITY-018|P3|4|图表调试属性触发内部校验|
|DJ-PARITY-019|P1|1|节末尾注被统一移到书末|
|DJ-PARITY-020|P1|1|接受整行删除后仍保留空行|
|DJ-PARITY-021|P1|1|WASM 在 Books 同时出现两层脚注|
|DJ-PARITY-022|P3|1|回流目录省略原页码|
|DJ-PARITY-023|P2|1|艺术字弧线与波形字距差异|
|DJ-PARITY-024|P1|2|VML 预览尺寸丢失后强制 4:3|
|DJ-PARITY-025|P1|1|WASM 丢弃顶部裁剪参数|

## 公式逐式索引

[完整 OMML、MathML、规范树及注释](../eval-output/epub-parity-audit/math-diff.json)。记号是树的文本投影，分母上下标等以原树为准。

|公式|编号|WASM 注释片段|判定|
|---|---|---|---|
|C13-M01|C13-01|<code>E = mc^{2}</code>|规范树一致|
|C13-M02|C13-01|<code>\frac{a}{b} + \frac{1}{2}</code>|规范树一致|
|C13-M03|C13-01|<code>\sqrt{2}</code>|规范树一致|
|C13-M04|C13-01|<code>x_{i}</code>|规范树一致|
|C13-M05|C13-01|<code>\frac{1}{4}</code>|记号一致，结构需复核|
|C13-M06|C13-01|<code>\frac{3}{8}</code>|记号一致，结构需复核|
|C13-M07|C13-02|<code>a^{2} + b^{2} = c^{2}</code>|规范树一致|
|C13-M08|C13-02|<code>F = ma</code>|规范树一致|
|C13-M09|C13-02|<code>x = \frac{- b \pm \sqrt{b^{2} - 4ac}}{2a}</code>|减号编码差异，需复核|
|C13-M10|C13-03|<code>\frac{x + 1}{x - 1} + \frac{\frac{1}{2}}{3}</code>|减号编码差异，需复核|
|C13-M11|C13-03|<code>\sqrt{x + y} + \sqrt[3]{27} = \sqrt{a^{2} + b^{2}}</code>|规范树一致|
|C13-M12|C13-03|<code>x^{2} + x_{1} + x_{i}^{n} + e^{- \frac{t}{\tau}}</code>|减号编码差异，需复核|
|C13-M13|C13-04|<code>A = \begin{bmatrix}
1 & 0 & 2 \\
 - 1 & 3 & 1 \\
4 & 2 & 0
\end{bmatrix}</code>|减号编码差异，需复核|
|C13-M14|C13-04|<code>f(x) = \left\{ \begin{aligned}
x, & x \geq 0 \\
 - x, & x &lt; 0
\end{aligned} \right.\ </code>|减号编码差异，需复核|
|C13-M15|C13-05|<code>\int_{0}^{1}{x^{2}dx} = \frac{1}{3}</code>|记号一致，结构需复核|
|C13-M16|C13-05|<code>\sum_{i = 1}^{n}i = \frac{n(n + 1)}{2}</code>|记号一致，结构需复核|
|C13-M17|C13-05|<code>\lim_{n \rightarrow \infty}\left( 1 + \frac{1}{n} \right)^{n} = e</code>|记号一致，结构需复核|
|C13-M18|C13-05|<code>\iint_{D}^{}{f(x,y)dxdy}</code>|记号一致，结构需复核|

## 输入与阅读器截图索引

|文件|DOCX SHA-256|子项|翻页总览|
|---|---|---:|---|
|C01-字符格式.docx|6d13231a7b22b01710cbcc51d643496746aa75e8ae043c7fe1a64e5c0ebfb352|13|[Books](../eval-output/epub-parity-audit/reports/apple-booksC01.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC01.jpg)|
|C02-段落.docx|f810250c16df9828d8303a2e93b106e995a8d1f6dc24f8b2a886ee389cf35906|10|[Books](../eval-output/epub-parity-audit/reports/apple-booksC02.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC02.jpg)|
|C03-样式.docx|3842a2a2e933a73e7df7829b17c54a19f9250a948e8f66b2351a575f4d6a0079|5|[Books](../eval-output/epub-parity-audit/reports/apple-booksC03.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC03.jpg)|
|C04-编号与列表.docx|d958e9808d77c44ba43ee78b05942158525d0f1e3c5aa9f50cf6c60a210b0e5d|7|[Books](../eval-output/epub-parity-audit/reports/apple-booksC04.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC04.jpg)|
|C05-页面与分节.docx|d88597e4ff797a9f5ffa32a568929c6ed1cd3b115e0d4ab645bdb315a90f809e|10|[Books](../eval-output/epub-parity-audit/reports/apple-booksC05.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC05.jpg)|
|C07-表格.docx|016a9fd8192f05e9349a46aea42ba24ca9480e167f9e1446c48fb563131b20fd|11|[Books](../eval-output/epub-parity-audit/reports/apple-booksC07.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC07.jpg)|
|C08-图片与绘图.docx|14442b8c0cd43758c2fe736c96d22f47a0d788c581d1b26059a84744bc4834f2|12|[Books](../eval-output/epub-parity-audit/reports/apple-booksC08.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC08.jpg)|
|C09-图表.docx|efdb5c06b7036c2673bfbeaefa020710fb8fa6e4d0e7319c23a7c9d0b847b2be|4|[Books](../eval-output/epub-parity-audit/reports/apple-booksC09.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC09.jpg)|
|C10-域与引用.docx|be1322d6b00b417f469e458ee20f2b1909ff076f15b17148a2225f810ce258de|8|[Books](../eval-output/epub-parity-audit/reports/apple-booksC10.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC10.jpg)|
|C11-脚注与尾注.docx|461e66af4882e942446d8cad2ad73bd0252d10c6ae9d470f6041ea5b95270c1b|4|[Books](../eval-output/epub-parity-audit/reports/apple-booksC11.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC11.jpg)|
|C12-审阅.docx|5158fa90eafbede71b9a2b306a36ee08b9029985c02bc4e4a974fbf1b1e8a67f|6|[Books](../eval-output/epub-parity-audit/reports/apple-booksC12.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC12.jpg)|
|C13-公式.docx|adc5d7b2eee00c3057a169aba45e0dca7618e0f9e369a6d0121008fac9771ab0|6|[Books](../eval-output/epub-parity-audit/reports/apple-booksC13.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC13.jpg)|
|C14-中文特殊排版.docx|43da30cb62e357acfe2366310bde67de8a32d73fff3705d12b6882a93bc12f0b|6|[Books](../eval-output/epub-parity-audit/reports/apple-booksC14.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC14.jpg)|
|C15-控件与对象.docx|f35c3a6c3e3126f796d2754ba28f2b2bef0fafd68bdfabc58a290320800204d0|5|[Books](../eval-output/epub-parity-audit/reports/apple-booksC15.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC15.jpg)|
|C16-国际化.docx|152fd79b7e3cace4639399ef367610cefd1830b7827ef081ad05290c9790bf41|3|[Books](../eval-output/epub-parity-audit/reports/apple-booksC16.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC16.jpg)|
|C17-文档级设置.docx|dfe2792fa390b9f24d6ff405434faf984ada5c0adf4101897a99afb508401192|4|[Books](../eval-output/epub-parity-audit/reports/apple-booksC17.jpg) · [Calibre](../eval-output/epub-parity-audit/reports/calibreC17.jpg)|

## 使用数据与未闭合项

[原稿](../eval-output/epub-parity-audit/source/) · [子项](../eval-output/epub-parity-audit/testcase-inventory.json) · [正文](../eval-output/epub-parity-audit/content-diff.json) · [XHTML](../eval-output/epub-parity-audit/xhtml-diff.json) · [CSS](../eval-output/epub-parity-audit/css-diff.json) · [布局](../eval-output/epub-parity-audit/layout-diff.json) · [图像](../eval-output/epub-parity-audit/assets-diff.json) · [对象](../eval-output/epub-parity-audit/objects.json) · [表格](../eval-output/epub-parity-audit/tables.json) · [图表](../eval-output/epub-parity-audit/charts.json) · [截图映射](../eval-output/epub-parity-audit/visual-diff.json) · [问题库](../eval-output/epub-parity-audit/issues.json) · [脚本](../eval-output/epub-parity-audit/scripts/)

- content-diff 的 blocks、raw、visible 按源、WASM、JS、实验顺序。visible 是结构提取候选，仍须看 computed display。diffs 顺序为源对 WASM、源对 JS、WASM 对 JS、WASM 对实验。每项为操作、两侧起止、两侧文字、辅助分类；重复文本导致的疑似移动须按节点复核。独立注释正文另查 comparisons/footnote.json、endnote.json。tr、td 表格内容与 SVG 文字不要重复加总。
- 图片与几何、作者规则、实际字体、边界和差异图已自动全量扫描。未逐张人工审定全部 2,736 个组合，未逐字符证明双向文字、全部变体和隐含编号的语义等价。OCR 用于位置索引，不代替人工读图。章节开始前的浮动水印、文末注释、标题与跨章分页可能落在相邻切片，需回到原图。表头推断、复杂重叠候选、Word 字体替换、每个字形和控件交互仍有未决项。
- Apple Books 未逐一点击全部链接、注释或遍历所有主题，Calibre 完成翻页与定位，没有全量交互。未运行真实 OLE、外链更新、外部字体许可嵌入或用户生产文档测试。没有修改引擎，实验结果不能代替正式修复回归。
- 下一步先推进 001–003 与规范门禁，修 004、005、006、007、019、020、024，按阅读器分开处理 008 和 021，保留 JS 正确裁剪、alt 与窄屏优势。再审定表头和强调语义、条纹、数学字符及默认排版，并用同一真实样本重复验证。单次 EPUBCheck 全过仍不足以批准完整替换。
