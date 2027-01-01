# Word 数学公式三方结构与语义审计

[公式视觉完整性检查与修复](visual/README.md) · [51 项实测](visual/after/display.csv) · [1,962 个组合](visual/after/results.csv) · [185 次双向滚动验证](visual/after/wheel.csv)

[MTEF 独立解码与分式、上下标修复](mtef/README.md) · [37 式三方对照](mtef/public.csv) · [51 项显示差异](mtef/display.csv) · [141 项复测](mtef/after.csv) · [最新 532 段](mtef/current.csv)

审计环境新增 Python 依赖 `olefile==0.47`。下方 133 项为第一轮记录。

[总目录](../../README.md) · [审计目录](../README.md) · [逐项结果](after.csv) · [修复前](before.csv) · [6 处变化](changes.csv) · [截图及节点坐标](screens/views.json)

## 验收结果

共检查 133 次公式或旧对象引用。计数保留合法重复，按原稿出现次数计算，每个引擎各有 117 个结构化 MathML、9 个可显示预览、7 个明确失败。失败均为有意构造的损坏样本。两端没有发现超出预期的遗漏、重复、错位或降级。对 37 个公开二进制样本仅证明两端在本次比较规则下一致。

| 原稿 | 引用数 | 验收依据 |
|---|---:|---|
| C13 | 18 | 直接计算 OMML |
| CAP-07、REG-03 至 REG-07、SIZE-10 | 7 | 含脚注和命名空间别名 |
| structures | 27 | 1 个 OMML，26 个旧公式，包含两次相同对象引用、两种 WMF 注释、表格和脚注 |
| extensions | 15 | 合成旧公式，含前后标、箭头和矩阵 |
| public-samples | 37 | 公开 MTEF 样本，双端对照 |
| fallbacks | 11 | 9 个预览、2 个明确失败 |
| extensions-invalid | 5 | 5 个明确失败 |
| Math 专项探针 | 13 | 分子分母交换、同式重复、前后标、上下限、空矩阵格、函数和下划线等 |

### 验证方案

1. [原稿与 EPUB 清点](../oracle/math_audit.py)使用 Python 标准库读取 Word 主文档、脚注、尾注和部件关系，区分 OMML、公式 OLE 及受控 WMF 样本。旧版样本先核对[清单哈希](../../../sites-docx/tests/fixtures/legacy-math/manifest.json)。保留关系 ID、目标路径、对象摘要、段落、表格标记和前文。按 OPF spine 读取 XHTML，依据注释引用目标匹配注体。130 个正文引用，另有 3 个脚注引用。正文中有两个表格内公式。
2. [独立语义树](../oracle/math_tree.py)分别读取 OMML 和 Presentation MathML。用有序槽位比较分子与分母、根式正文与指数、上下标基底、左侧前置标、运算符上下限、括号、矩阵行列和空单元格。忽略样式包装及 TeX 注解，归一化减号和空白。CSV 中 expr 是便于阅读的简写，原生公式按嵌套元组比较。shape 另存 MathML 标签序列。
3. 先验证每个正文或注释范围内的数量，再按范围内顺序、表格内外、前文后缀和公式树共同检查。120 个引用有非空前文锚点，另外 13 个主要依靠顺序和结构。专项探针 Q01 与 Q03 刻意相同，Q02 交换分子分母。[测试](../oracle/test_math_audit.py)人为交换、删除、重复条目并验证能发现错误，另覆盖上下标、根指数、空格位和符号改变。
4. 旧公式以[受控样本生成配方](../../../scripts/make-legacy-math-fixtures.mjs)独立编写预期。41 个合成结构化引用核对主要运算和参数，16 个异常引用核对降级。预览需存在可解析的 SVG 和预期 α+x² 对应文字序列，失败需存在可读提示。原始 MTEF 文件未另写第三套全量解码器。37 个公开样本标为 pair-only，来源见[许可与出处](../../../sites-docx/tests/fixtures/legacy-math/public-provenance.json)。
5. 12 项两端表示不同，其中 8 项含成对箭头或鱼叉，按上箭头、下箭头、上标和下标对应核对，另 4 项涉及 sin 或 ln 的隐式函数应用符。保留原始表达式。51 项旧公式的 inline/block 标识不同，列在 js_display、go_display 中。两端对独立段落和 MTEF 自带标志的处理不同，未将显示方式判为运算错误，也未证明版式一致。

### 分项修复

| 条目 | 复现与修复 |
|---|---|
| Math Q04 | Go 原有空基底 msubsup 后再跟 x。现将 i、n 放入 x 的 mmultiscripts 和 mprescripts，恢复结构归属。 |
| REG-06 第 1 式、Math Q07 | Word 明确指定 undOvr，Go 写成侧标。改为 munderover，并禁止可移动限值。REG-06 上下限的横坐标约从 156、165 调整到 157、157 CSS px。 |
| C13 第 5、6 式 | Go 丢失 lin、skw 分式样式。现与 JS 同用 bevelled 属性表达斜式意图。Chrome 仍显示为上下分式，不能据此认定视觉通过。noBar 另有 Go 单元测试。 |
| public-samples 第 32 式 | JS 将 MTEF 模板 11 的缩小分式当成斜式。对照[原有读取器](../../../patches/0006-docx-legacy-math.patch)后修复为 mstyle displaystyle=false 包含 mfrac，并增加公开样本回归。 |

Go 的[处理代码](../../go-wazero/standalone/native-math.js)位于单文件增强 EPUB 写出后、包检查前。仅处理主文档中与目标结构、顺序、操作数匹配的简单情况，跳过自定义 Lua、旧公式和注释。数量不一致不写回。未更改 WASM 或网站 Pandoc 路径。JS 的[旧公式解析器](../../../docx-js/packages/math-engine/src/legacy/mtef-parser.ts)修复已同步到网站 SDK。原 [532 段台账](../grid/current.csv)只有 317、462 两条节点路径变化，分别增加 mstyle 和将 msubsup 改为 munderover。[新路径基线](current.csv)保留全部原始文字。

### 浏览器证据

使用 Chrome 390 × 540，同一输入和设置，禁用脚本与外网。[16 张截图](screens/)覆盖 Math、REG-06、C13、公开第 32 式，各两端修复前后。取样数学符号横向未越出视口。未穷举检查每个字形的遮挡、缩放、读屏或其他阅读器。

| 修复前 | 修复后 |
|---|---|
| ![Go 前置标和积分](screens/before-Math-go.png) | ![Go 前置标和积分](screens/after-Math-go.png) |
| ![JS 公开样本](screens/before-Public-js.png) | ![JS 公开样本](screens/after-Public-js.png) |

### 回归与复现

- 使用 CGO_ENABLED=0 的 Go + wazero，WASM SHA-256 为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351。[264 本主语料索引](integrity-books.csv)加编号、公式专项各两本，最终 268 本 EPUBCheck 5.3.0 无消息。[前测摘要](before.json)和[定向复测](after.json)包含重复样本，未额外计数。
- Go 测试、Python 26 项、JS 数学 17 项、写出 42 项、SDK 30 项通过，网站类型检查、测试和构建通过。回归保留 89、592、532、表格 1032 格与 2654 段边、编号 148 项与专项 26 项。JS 构建过程中受影响的批次作废，固定构建后从头重跑。路径锁拦截的两条变化逐项核实后，从表格门禁继续执行剩余阶段。未发布。
- 按[环境说明](../../docx-epub-testing.md)构建两端 CLI，在项目根运行 `bash docs/epub-audit/oracle/run.sh "$OUT"`，使用新目录。新增 [Math.docx 生成器](../oracle/math_sample.py)、final-probes 和 math.csv。单独复核用 `python3 -B docs/epub-audit/oracle/math_audit.py "$OUT" "$OUT" "$OUT/math.csv"`。截图工具 [math-view.cjs](../oracle/math-view.cjs) 接收解包目录和已存在的图片目录，前后材料按 before-Math-go 等命名，其他前缀见截图文件。
- 范围限于当前语料和支持的 XML 结构。没有从图片推断公式，没有验证全部预览像素、MTEF 装饰和箭头长度、所有数学字体、运算优先级的代数等价、任意复杂脚注及隐藏修订组合。相同无锚点表达式互换仍可能无法区分。分页及页眉页脚声明继续排除。
