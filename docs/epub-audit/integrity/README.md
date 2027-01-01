# Word 全文完整性与 EPUB 隐私检查

[表格最终属性与全文分类](../grid/README.md) · [原 532 段](../grid/ledger532.csv) · [当前逐段结果](../grid/current.csv) · [当前 264 本](../grid/integrity-books.csv)

> 以下为历史基线。页眉页脚及对应独有声明现已排除，最新结论见上方报告。

[目录](../../README.md) · [复现环境](../../docx-epub-testing.md) · [此前 592 项定位](../location/README.md) · [264 本输出索引](integrity-books.csv) · [正文及检查结果摘要哈希](reviewed.csv)

## 本轮结论

132 个输入分别生成 JS 和 Go + wazero 阅读版。发现并修复 JS 默认保留隐藏原文、Go 漏处理 webHidden、双方漏掉 REG-15 独有默认页眉文字。当前样本未确认其他正文丢失、重复或错位。该结论限于已提取的有效文字和复核过的差异，不能作为任意稿件脱敏证明。

|样本组|EPUB|包内成员|全文差异段|隐藏或删除段检查|详细数据|
|---|---:|---:|---:|---:|---|
|主样本、继承及旧公式|44|440|403|32|[汇总](final/summary.csv) · [差异](final/gaps.csv) · [残留](final/privacy.csv)|
|回归样本|218|1,975|129|8|[汇总](batch/summary.csv) · [差异](batch/gaps.csv) · [残留](batch/privacy.csv)|
|新增综合样本|2|18|0|16|[汇总](privacy/summary.csv) · [差异](privacy/gaps.csv) · [残留](privacy/privacy.csv)|

[原 262 本检查索引](checks.csv) 与 [新增两本 EPUBCheck 报告摘要](privacy/epubcheck.json) 均为零消息。Go 使用 CGO_ENABLED=0 和实际 WASM，核对清单 SHA-256 为 `73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351`。

## 方案及判定

1. [独立提取器](../oracle/integrity.py) 直接打开 Word XML，不调用任一转换器。使用 [原稿属性模块](../oracle/word.py) 独立计算各部件的样式标志，遍历 XML 顺序，记录文字段编号。保留插入和移动目标，排除删除、移动来源及已删除行。Ruby 先基字后读音。AlternateContent 取首个 Choice，无 Choice 才取 Fallback。单独提取脚注、尾注、页眉和页脚。
2. 按 container、OPF、spine 解析 XHTML，排除单独书名页、注释容器、返回标志及制表装饰。保存正文顺序并用 NFC 规范化。文字比较移除空白，按相同字符对应的间隔另做空白检查。整流比较使用 SequenceMatcher 并关闭自动忽略高频项，记录两边起止位置、原稿文字段及章节。分类 extra-or-moved 仅表示新增串也曾出现于原稿。
3. 532 段中 520 段为输出多出的字符序列，主要有 Go 生成的书名标题、列表编号、图表和公式文字、艺术字与域结果、恢复的独有页眉。12 段替换均在 C10 索引，来自纸页数字改为可点击序号。其余索引标点可能另列为新增串。没有独立删除段。原稿比较层以 w:t 为主，图表和公式插入量不能代替图表数值和数学结构验收。完整差异按样本保留，不将哈希稳定计为语义等价。
4. [主样本注体](final/stories.csv)、[回归部件](batch/stories.csv) 共 50 条脚注尾注结果及 2 条独有页眉结果。每条均找到一次。注体按包含该文本的注体节点数量检查，链接关系仍由前一轮独立检查。C12 移动段落在接受修订后的正文恰好出现一次。
5. 对 EPUB 所有 ZIP 成员检索原始 UTF-8、较长片段 UTF-16LE 及常见文本成员的解码内容，另将 XML 节点文字拼接以发现拆标签残留。56 条中 38 条未命中，16 条同字碰撞包括 C10 六个目录页码、C12 的单字数字及移动后仍应出现的文字，各两端。另 2 条删除词 entry 和 big 命中样式选择器，检查具体 CSS 后单列 selector。没有未分类 residual。碰撞项不能单独证明对应字符已移除。
6. [综合样本生成器](../oracle/integrity_sample.py) 含标题及正文隐藏、样式继承、直接取消、移动、删除、插入、重复段落、删除行和特殊字符。8 个唯一标记在两本书中均未检出，规范化有效文字各 178 字符，顺序完全匹配。[反例测试](../oracle/test_integrity.py) 检查删除、复制、换序、同形空白，以及非 spine 文件、二进制成员、实体和拆分标签中的残留。

## 空白与符号

[主样本空白](final/spaces.csv) · [回归空白](batch/spaces.csv) · [综合样本空白](privacy/spaces.csv) · [主样本符号](final/symbols.csv) · [回归符号](batch/symbols.csv) · [综合样本符号](privacy/symbols.csv)

5,168 个间隔中 4,911 个逐字符一致，178 个有空白布局差异，53 个被生成内容或结构打断，26 个没有文字型间隔。最后 26 个属于 C02 制表排版，两端均核对 4 个前导符行和 5 个小数对齐行，未逐个测量制表距离。没有检出特殊空格种类改变。符号表中换行总数含 XHTML 排版空白，不能直接解释成手动换行数量。

综合样本另逐项要求普通不换行空格、全角和窄不换行空格、不换行连字符、软连字符、Unicode 符号、emoji、Symbol F061 对应 α、显式 br 及制表两边文字。Go 将本例普通制表转换为两个空格，JS 为制表字符。其余字体私用码若遇到会进入 unsupported，尚未建立全字库独立映射。

## 修复与双重验收

- JS 54b16fd 将普通 EPUB 的 CLI、SDK、写入器默认改为移除已解析的隐藏文字。用户显式传 `--omit-hidden-text=false` 或 `omitHiddenText: false` 仍可保留。保留原稿页码模式只允许目录页码的 webHidden 例外，vanish 仍优先。
- xpandoc 2e072bc 将 webHidden 接入 Lua 样式和直接格式，支持显式关闭。首次修复导致保留模式的目录前导符测试失败，修正了目录页码和空制表处理，普通隐藏文字仍移除。
- JS 005b7b4 和 xpandoc a177b0c 恢复只出现于默认页眉、页脚的纯文字段落，在阅读版按文本去重。Go 只从内部关系读取常规命名的部件，保留原段落属性供 Reader 处理。自动页码域、绘图、混排复杂部件、首页和偶数页独有文字未全面覆盖。相同文字承担不同分节含义时，按文字去重仍有局限。
- 网站独立同步 75380dd 和 3d837d7。类型检查、网站测试及构建通过，未发布。独立 Python 测试 19 项，Lua 探针 20 项，JS 写入器 42 项、SDK 30 项、样式 10 项及 Go 单元测试通过。

|同输入、同 Chrome 390×620|JS 前后|Go 前后|
|---|---|---|
|早期 6 标记探针|[前](screens/Integrity-before-js.png) · [后](screens/Integrity-after-js.png)|[前](screens/Integrity-before-go.png) · [后](screens/Integrity-after-go.png)|
|C01 原稿隐藏文字|[前](screens/C01-before-js.png) · [后](screens/C01-after-js.png)|[前](screens/C01-before-go.png) · [后](screens/C01-after-go.png)|
|REG-15 独有页眉|[前](screens/REG-15-before-js.png) · [后](screens/REG-15-after-js.png)|[前](screens/REG-15-before-go.png) · [后](screens/REG-15-after-go.png)|

[解包片段](screens/code.json) · [文字边界](screens/bounds.json) · [早期修复前](screens/before-privacy.csv) · [早期修复后](screens/after-privacy.csv)。截图使用各功能修复时的同输入输出，早期 6 标记版本与最终 8 标记版本分开记录。早期 JS 有三处包内残留但页面不可见，Go 有一处可见；修复后两端均无该组残留。测量的目标段落横界在 8 至 382px 内。未全书逐像素核验。

## 自动回归和边界

按[自动化测试说明](../../docx-epub-testing.md)构建 CLI 后从仓库根执行 `bash docs/epub-audit/oracle/run.sh "$out"`。原 262 本规范验收完成后，新增 [integrity.sh](../oracle/integrity.sh) 生成 2 本，输出 final、batch、privacy 下的 integrity 目录。已有同版本 262 本结果时可单独运行新增脚本。[复核器](../oracle/integrity_verify.py) 将正文、差异、空白、部件、符号和残留的摘要与 reviewed.csv 对照。首次建立基线时按预期拒绝缺失记录，复核并保存后复跑通过。不要自动覆盖基线，不要使用 Python -O。

本检查器用于受控测试资料。报告保留正文差异片段，不应直接公开私人稿件的报告。未做图片 OCR、加密或压缩附件内层递归、所有字符编码、所有域实时计算、CSS 伪元素与复杂图形的穷举检查。扫描只能发现已提取的原稿片段，短字和正文同字须人工判断。默认移除隐藏文字不等于完整文档脱敏。
