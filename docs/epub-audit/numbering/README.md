# Word 自动编号与列表语义三方审计

[总目录](../../README.md) · [审计目录](../README.md) · [142 段逐项台账](ledger142.csv) · [全部 148 项](numbering.csv) · [修复前](previous.csv) · [264 本索引](integrity-books.csv)

## 结论

原有 142 段中 141 段原先通过，1 段在 Go XHTML 中存在错误的列表序号。复测 142 项通过。另纳入 2 个标题混合片段及两端各 2 个不产生文字差异的图片项目符号，合计 148 项通过。统计只对应这批受控输入。

| 原稿 | 纯编号片段（两端合计） | 额外检查 | 结果 |
|---|---:|---:|---|
| C04 编号与列表 | 112 | 4 | 最深五级，含样式标题、中文、圈号、法律编号、符号和图片 |
| C10 域与引用 | 12 | 0 | 两章三级标题与正文对应 |
| REG-02 | 9 | 1 | 第 453 段已修复 |
| ST-08 | 1 | 1 | 书名与首项分离检查 |
| upstream 两份域样本 | 8 | 0 | 无序列表各两项 |

其中 26 条为标题，其余 122 条为列表。第 43、100 段的旧差异串 1.1一. 跨段，包含前一段的文字后缀。按实际标记节点复核，Word 第 55 段和两套 EPUB 均为“一.1.1”。原 532 段用于定位，保留合理的生成文字。

## 方案

1. [独立原稿检查器](../oracle/numbering.py)直接读取 WordprocessingML，解析文档、样式及编号。按 basedOn 链、段落直接 numPr、编号级 pStyle 计算来源，按 numId 查找 abstractNumId 和级别覆盖，排除删除、移出及删除行。显式 numId=0 停止编号。
2. 每个具体列表实例独立计数。展开 lvlText 时按引用级别选有效格式，isLgl 启用十进制。分别计算起始、递增、父级触发重启和 lvlRestart=0。依据 [Microsoft startOverride 说明](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.startoverridenumberingvalue?view=openxml-3.0.1)，每次重新开始均应用覆盖值。
3. [EPUB 检查器](../oracle/number_report.py)从 spine 读取实际段落、标题、编号节点及图片引用，按顺序、正文和章节核对。检查每项的编号文本、标题级别、li 深度、实际父项、同级原生序号以及重复标记。父项编号以单本书的编号项顺序计数，0 表示顶层。图像检查仅确认标记节点和包内非空资源。历史 gap 按书内顺序关联并核对章节，保留原 fragment，编号预期独立计算。
4. [合成探针](../oracle/number_sample.py)让三个实例共享模板，交错递增，覆盖子级起始值 5、禁止第三级重启、罗马格式覆盖、样式继承和取消。[探针门禁](../oracle/number_probe.py)额外核对 Mike 是普通段落。按 Word 预期依次得到 1.、1.5.、a)、1.6.、b)、2.、2.5.、1.、3.、I)、I.1.、4. 和无编号。

## 修复记录

| 问题 | 实测和修复 |
|---|---|
| 不同实例串号 | JS、Lua 从按模板共享状态改为按具体实例维护。Hotel 从 3. 恢复为 1.，India 返回原列表后为 3.。 |
| 仅首次使用覆盖值 | 两端 Golf 从 2.1. 修正为 2.5.。 |
| 禁止重启 | Go Echo 从 a) 修正为 b)，保留 JS 正确表现。 |
| 格式覆盖与继承 | 两端从有效覆盖级别取数值和格式，Juliet 和 Kilo 为 I) 和 I.1.，Lima 经 ListChild → ListBase 延续到 4.。 |
| 列表结构 | Go 在实例、层级或序号不连续时分组，并按计数设置有序列表起点。REG-02 RestartOne 文字为 1.，此前 ol 从 3 起、该项排第三，原生序号却为 5。现为新列表第 1 项。Mike 取消编号后脱离前一个 li。 |

[JS 引擎](../../../docx-js/packages/ir-style/src/layout/numbering-engine.ts) · [Lua 引擎](../../../filters/lib/numbering.lua) · [探针修复前](before.csv) · [修复后](after.csv) · [旧产物摘要](before.json) · [新产物摘要](after.json)

探针每端 13 条，修复前 JS 6 条、Go 8 条不符，含后续连带串号，修复后 26 条通过。该数值不计作 14 个独立根因。前后两次使用同一探针原件。after.json 还列出 C04 和 C10 的定向复测。

## 验收与复跑

- CGO_ENABLED=0，wazero 加载 SHA-256 为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351 的 WASM。132 份原稿双端共 264 本，加上独立探针双端 2 本，EPUBCheck 5.3.0 均无消息。
- Python 23 项、Lua 20 项、JS 样式 13 项、写出 42 项、SDK 30 项、Go 测试通过。网站同步、类型检查、测试和构建通过。未发布。历史 89、592、532 及表格检查通过。初次索引点击进程停滞，单独重跑通过 4 次点击，后续阶段分段执行。新门禁已单独执行并与本轮结果对照。
- 同一 Chrome，390 × 720，禁用脚本及外网。[截图](screens/)和[解包正文、序号与文字矩形](screens/views.json)覆盖 Numbers 和 REG-02，修复后各行在视口内且纵向不重叠。两端间距和书名呈现不同。样本未设专门的缩进，层级按 DOM 验证。未验证其他阅读器或读屏软件。
- 按[测试环境说明](../../docx-epub-testing.md)构建两个 CLI 后，在项目根执行 `bash docs/epub-audit/oracle/run.sh "$OUT"`，OUT 使用全新目录。新增输出为 numbering.csv、Numbers.docx、after/、after.csv。历史对照需保留修复前产物。将两期探针和 REG-02 解包到以阶段、样本、引擎命名的目录（例如 before-REG-02-go），用 `node docs/epub-audit/oracle/number-view.cjs "$ROOT" "$SCREENS"` 生成图像及 HTML 证据。

| JS 修复前 | JS 修复后 | Go 修复前 | Go 修复后 |
|---|---|---|---|
| ![](screens/before-Numbers-js.png) | ![](screens/after-Numbers-js.png) | ![](screens/before-Numbers-go.png) | ![](screens/after-Numbers-go.png) |

## 未证明的范围

检查器以受控文档的常规部件路径和正文为范围。多段列表项、跳级无父项、复杂修订与隐藏文字组合、脚注及表格独立计数域、深层 numStyleLink、更多本地化编号格式、非零自定义重启触发条件、CSS 计数器或 li 自带 value、图片符号像素和辅助技术实际朗读仍需专项样本。普通分页和页眉页脚声明继续排除。
