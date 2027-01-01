# DOCX → EPUB 双引擎规范检查和语义复核

[12 出版信息与资源完整性](publication/README.md) · 来源优先级、同名图片、封面与资源依赖图。

[11 字体、字形与符号完整性](fonts/README.md) · 扩展 I 区选字、嵌入许可、实际字体和空框对照。

[10 图片与高级图形变换](geometry/README.md) · 角标像素、同名节点、跨组端口与无缓存组织图。

[09 嵌入对象与旧式对象降级](embedded-objects/README.md) · OLE、工作簿、旧公式和预览错配复测。

[08 复杂表格与跨屏阅读](tables/README.md) · 逻辑列、合并、边框与双端滚动实测。

[07 东亚排版与复杂文字方向](typography/README.md) · 注音、双向隔离、竖排与逐字边界。

[06 样式继承与最终 CSS](styles/README.md) · 开关、条件表格、编号、主题与浏览器计算值。

[05 脚注、尾注与返回关系](./notes/README.md) · 原稿引用图、双端编号、弹窗与回链复测。

[04 书签、交叉引用与章节导航](navigation/README.md) · 双端落点、目录层级、故障注入与截图复测。

[C08 混合组合、媒体关联、绘制顺序和凹形环绕](mixed/README.md) · Word 样本、实测证据与复测。

[C08 组合与画布子图、父子变换和同段多图环绕](composite/README.md) · Word 样本、四角测量与碰撞回归。

[C08 Word 浮动图、点击关系、文本框内图与正文环绕](floating/README.md) · 三阶段证据及故障注入。

[C08 超链接图片裁剪、旋转与翻转双引擎回归](linked-pictures/README.md) · 原稿、解包代码、截图与复测命令。

[Word 图片和 EPUB 无障碍审计](accessibility/README.md) · [修复对照](accessibility/changes.md) · [一键复测](accessibility/run.sh)

[三层组织图、显式连接与阅读放大](relations/README.md) · [逐节点与连接](relations/after/relations.csv) · [回路图](relations/feedback/relations.csv)

[Word SmartArt、绘图与锚点审计](drawings/README.md) · [102 条对象对照](drawings/after/objects.csv) · [306 条渲染检查](drawings/after/geometry.csv)

[Word 图表与嵌入 Excel 审计](charts/README.md) · [14 段逐项分析](charts/after/segments.csv) · [144 条 SVG 反算记录](charts/after/points.csv)

[公式视觉完整性检查与修复](math/visual/README.md) · [51 项实测](math/visual/after/display.csv) · [1,962 个组合](math/visual/after/results.csv) · [185 次双向滚动验证](math/visual/after/wheel.csv)

[MTEF 独立解码与分式、上下标修复](math/mtef/README.md) · [37 式三方对照](math/mtef/public.csv) · [51 项显示差异](math/mtef/display.csv) · [141 项复测](math/mtef/after.csv) · [最新 532 段](math/mtef/current.csv)

审计环境新增 Python 依赖 `olefile==0.47`。下方 133 项为第一轮记录。

[数学公式语义审计](math/README.md) · [133 项逐式对照](math/after.csv) · [修复记录](math/changes.csv) · [最新 532 段路径](math/current.csv)

[自动编号与列表语义审计](numbering/README.md) · [142 段台账](numbering/ledger142.csv) · [148 项核对](numbering/numbering.csv) · [重启探针](numbering/after.csv)

[表格最终属性与全文分类](grid/README.md) · [原 532 段](grid/ledger532.csv) · [当前逐段结果](grid/current.csv) · [当前 264 本](grid/integrity-books.csv)

[全文完整性和隐藏内容复核](integrity/README.md) · [264 本结果](integrity/integrity-books.csv) · [正文差异](integrity/final/gaps.csv)

[内容定位与空白修复](location/README.md) · [592 条逐项台账](location/ledger592.csv) · [最新三方属性明细](location/expanded.csv)

[表格继承与开关计算](inheritance/README.md) · [89 条逐项复核](inheritance/ledger.csv) · [继承审计明细](inheritance/comparison.csv)

[段落与表格对齐修复、粗体开关追踪](alignment/README.md) · [上一轮三方属性明细](alignment/comparison.csv)

[自动化测试体系](../docx-epub-testing.md) · [Word 原稿三方属性对照与修复记录](../epub-audit/three-way/README.md) · [文档目录](../README.md)

2026-12-27 · macOS ARM64 · [逐本结果与 SHA-256](checks.csv) · [114 个原稿子项](sections.md) · [计算样式差异](properties.csv) · [语义断言结果](semantic.txt) · [截图](screens/) · [JS 实现位置](../../docx-js/docs/filters/lua-audit.md)

## 结论

每份 DOCX 由 docx-js CLI 和 CGO_ENABLED=0 的 Go + wazero 单文件 CLI 分别转换。每本 EPUB 都用 EPUBCheck 5.3.0 完整检查出版物，未跳过章节或筛除规则。以退出状态和 JSON messages 双重判定。两次检查之间保留了原始产物。最新一轮 260 个返回值全部为 0，260 份 messages 全空。

|来源|DOCX|修复前 JS 通过|修复前 Go 通过|最终 JS / Go 通过|
|---|---:|---:|---:|---:|
|probe，C01–C17，缺 C06|16|16|16|16 / 16|
|sites-docx 旧公式|5|4|5|5 / 5|
|tests/fixtures 下一级目录|109|109|107|109 / 109|
|合计|130|129|128|130 / 130|

初始 Go 两份转换中止，未产生可检查文件。初始 JS 一本有 23 个错误位置。另有规范合格但缺内容、窄屏右端不可见的案例。统计以输入路径为单位，不推断所有 Word 文档均可通过。

## 分项修复与回归

1. **段内显示公式**。docx-js c83a70f 修复 public-samples 的 23 处 RSC-005。段内用可作行内内容的 span 保留块级显示。writers/test/reflow.test.mjs 检查 37 棵 MathML、23 条块公式及段内结构。两引擎各自修复前后的 37 棵 MathML 原始字节均相同。
2. **缺书签的域**。xpandoc 7273a28 在全树收集 ID 后处理 REF 和 PAGEREF。仅将失效的域链接变为保留缓存文字的 span，报告 FIELD_TARGET_MISSING。普通坏链接仍接受严格校验。clean_test.go 验证前向引用及边界。field_no_instrText 和 field_tracked_instrText 均保留 Target B。原文已有的引用错误提示也保留。Go 修复前无 EPUB，无法补拍。[修复后](screens/final-fixtures-no-go.png) · [JS 对照](screens/final-fixtures-no-js.png)
3. **旧式窗体**。xpandoc 687e3cc 在增强 Reader 临时副本中补缺失缓存，覆盖正文、脚注和尾注。优先当前状态，已有缓存保持，索引无效或无分隔符等无法恢复的情况报告 FORM_RESULT_UNRESOLVED。C15-03 恢复 3 项，原有默认文字未重复。forms_test.go 检查优先级、转义、幂等及无效选项。[Go 修复前](screens/before-form-go.png) · [Go 修复后](screens/final-form-go.png) · [JS](screens/final-form-js.png)
4. **窄屏长矩阵**。docx-js 7f105cf 为行内矩阵加局部滚动，xpandoc 24f9982 为已清理的原始 MathML 矩阵增加滚动容器。对应上两套 Writer 和 clean_test 回归。390×620 Chrome 实测 matrix_2x1 的表格左边界均为 58.14 px，原右边界 JS 461.38、Go 452.39 px。容器分别滚动 79、70 px 后右边界为 382.38、382.39 px，公式末尾可见。[JS 原图](screens/math-public-js.png) · [左端](screens/final-public-js.png) · [右端](screens/final-public-js-right.png) · [Go 原图](screens/math-public-go.png) · [左端](screens/final-public-go.png) · [右端](screens/final-public-go-right.png)
5. **SDK 体积**。docx-js 09d5d96 为分块 SDK 入口启用空白压缩，gzip 从 133163 降到 116916 字节，原 DJ-27 的 130 KiB 上限保持。该修改仅涉及浏览器 bundle，CLI 不使用该入口。网站独立快照提交 b1d011b、37af205，未发布。

## 18 个 Lua 模块逐项判断

表中 JS / Go 顺序固定。以原稿、结构、实际计算属性及现有回归共同判断。相同数量只能支持对应断言。未覆盖的分支和输入不能判为等价。

|模块|属性和语义依据|实测及仍需判断的范围|
|---|---|---|
|schema|版本、类型、布尔值、协议入口|JS 使用 DocumentIR，Go 消费 Pandoc 元数据。IR 测试与正常转换通过，协议不互换，异常元数据映射未穷举|
|resolve|C03 默认样式、继承、字符与段落样式、直接覆盖、条件格式|5 项文字顺序相同。两张表各 40 个单元格，th 为 0 / 9。尚未逐层证明每一属性的来源|
|theme|字体槽、颜色引用、tint 和 shade|结合 FONT、COLOR 测试看 C01。没有发现 C01 对齐文字前景色差异，缺主题与舍入边界仍需专样|
|font|C01 中西文槽、字体列表、粗体、斜体、字间距|有文字的元素声明字体族组合 9 / 10，C01-01 的首个差异是 Arial 后的回退列表。未测实际字形由哪种字体绘制|
|size|半磅、基准、嵌套相对字号和行高|C01 计算字号字符串 17 / 18 种，C07-06 有 15.9997 与 16 px 的舍入差。数值变化需结合父级判断|
|color|前景、背景、高亮、段落及单元格底纹|C01-07 的 206 个对齐字符只发现字体族差异。C05 内部资料颜色及 C10 域背景不同，暗色主题未测|
|css|类注册、去重、样式表加载、计算值|23 个计算属性中 18 个出现差异，详见 CSV。CSS 类名不参与等价判定。祖先装饰线、伪元素和继承需另外检查|
|diagnostics|级别、代码、严格失败、隔离|新验证 FIELD_TARGET_MISSING、FORM_RESULT_RESTORED、FORM_RESULT_UNRESOLVED。JS 使用独立报告，未强行统一代码。附件失败后再次运行通过|
|para|C02 首字、缩进、段距、制表、引导线|对齐字符 158 / 638 中 480 字为三串重复引导符。Go 裁切装饰串，两侧页码 1、12、23、34 全可见。JS 中点与点线外观接近，未要求逐像素复制。[JS](screens/final-C02-js.png) · [Go](screens/final-C02-go.png)|
|table|C07 行列合并、表头、旋转、边框|20 张表，10 个跨度与对应文字前缀一致。原稿两行 tblHeader 各三格，JS 6、Go 61 个 th。重复标题行不能独自决定语义表头。C07-06 有 11 字 sideways-rl 与 vertical-rl 不同，需逐格核对方向和表头关联|
|numbering|C04 多级、重启、中文编号、图片符号|排除标题和空图片容器后 49 个列表文字标记逐项相同，7 个标题文字含编号相同，图片各 2 张。Go 标题直接含编号，JS 另包 span|
|section|C05 节边界、栏顺序、水印|正文探针字符对齐，各有 1 张图片。未将纸面垂直居中和奇偶页留白列为缺陷。独有页眉内容仍需独立核验|
|drawing|C08 锚点、形状、裁剪、文本框|双方各 25 个 SVG、18 张图。未逐图确认连接端点、遮挡和裁剪矩形|
|chart|C09 轴标签、图例、数据标签|7 个 SVG，118 个 SVG text 按顺序去空白相同。未证明每条曲线的坐标或次轴尺度相同|
|fields|C10 REF、TOC、索引及 C15 窗体|26 个正文链接文字顺序一致。两份缺书签及 3 个缺缓存结果已修复。未刷新外链、宏或动态计算域|
|notes|C11 引用编号、正文、注体、返回目标|逐一解析 14 个引用，检查目标内唯一指回原引用的链接。剔除标签、回跳文案和空白后，编号与注体一致。JS 部分注体单独放 notes.xhtml。未验收阅读器弹窗|
|east-asian|C14 注音、EQ、双行合一、合字、方向|11 组 ruby 的基字和注音串相同。分组展示位置及不同排版引擎的竖排效果仍待测|
|east-asian-width|Unicode W/F 区间端点和顺序|直接比对两份源码中 128 对端点，全部一致。不能据此推断组合字素或 emoji 的实际占宽|

## 测量和复现

原始 EPUB、解包目录、日志、JSON 和 styles.json 位于本机 docs/go-wazero/standalone/evidence/local/epubcheck，未加入 Git。保留 before、math、fixtures 为起始版本，final 和 final-fixtures 为最终版本。对照脚本需要前后两组数据。原稿 probe、相邻 docx-js 及 sites-docx 为本地依赖。只运行规范检查可单独使用前两个 Python 命令，使用新的输出目录。批处理通过 JDK 调用 EPUBCheck API，每本独立报告。仅在可信测试样本上运行浏览器脚本。

~~~sh
export EPUBCHECK_JAR="$HOME/.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar"
(cd docx-js && npm run build)
(cd docs/go-wazero/standalone && bash build.sh && CGO_ENABLED=0 go test . && python3 attachments_test.py)
d=docs/go-wazero/standalone/evidence/local/epubcheck
python3 docs/epub-audit/check.py "$d/final" probe/C*.docx sites-docx/tests/fixtures/legacy-math/*.docx
python3 docs/epub-audit/fixtures.py "$d/final-fixtures"
# Playwright 需可由 Node 解析，并安装 Chrome
node docs/epub-audit/render.cjs "$d"
node docs/epub-audit/edges.cjs "$d"
python3 docs/epub-audit/compare.py "$d"
python3 docs/epub-audit/semantic.py "$d"
~~~

以 Word 段落编号划分子项，浏览器按章节 DOM 顺序抽取带直接文本的元素，以最近的编号归组。去空白后使用 SequenceMatcher 对齐，按匹配字符比较直接承载元素的 23 个计算属性。properties.csv 共 332 条子项和属性组合，记录差异字符数和首个样例。此方法包含数学注释、SVG 文本及隐藏文字，遗漏独立注释文档、伪元素与空白语义，混合内容的文字归属也可能偏移。C01-10 默认 JS 保留隐藏文字，Go 移除，涉及隐私时应启用 JS 的 --omit-hidden-text。C13 的 TeX 注释序列化不同。截图使用 Chrome 打开解包 XHTML，未运行专用 EPUB 阅读器、无障碍朗读或全书逐页截图。未覆盖 C06、其他平台或线上部署。

docx-js 十套测试共 154 项通过，依次为 ir 2、core-io 6、ooxml-reader 13、ir-style 9、math-engine 17、rich-objects 18、asset-pipeline 7、writers 40、sdk 30、citations 12。SDK 体积调整后重跑末三套。Go test、vet、Lua 附件及封面回归通过。网站首轮 typecheck、npm test、build 和隔离浏览器测试通过，更新矩阵快照后重跑 typecheck、build 和隔离浏览器测试。构建保留已有 CommonJS import.meta 警告。

- Go 可执行文件 SHA-256 为 b6d88c78ace633ce284e17a1c18643c0f8e24e9cac347454433b4b206d4f9e06
- dist/pandoc.wasm 与 manifest 的 SHA-256 均为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351
- EPUBCheck JAR 的 SHA-256 为 f7f96617c929371821609b88c8484d6dc9f24fe916499863c46094c5fb778a65
