# Pandoc DOCX 样式增强开发任务书

## 最小 Reader 补丁、Lua 插件、跨平台构建与本地 WASM 自动化测试

版本：2.0  
编制日期：2026-09-07  
状态：开发与验收规范，尚未实施  
建议上游基线：Pandoc 3.11，实施时锁定该 tag 对应的完整 commit。

> 核心原则：Reader 只采集并携带支持范围内的源格式与必要上下文；继承解析、主题解析、字号归一化、字体策略、颜色策略和 CSS 输出均在外部插件完成。测试必须执行实际发布的同一份 `pandoc.wasm`，在本地 WASI 运行时完成，不依赖浏览器。

本任务书中的 `pandoc-plus`、`pandoc-wasm-run`、`docx_style_data`、脚本、配置项及测试编号是待开发的项目接口，不是上游已有功能。本次交付的是任务与测试规范、测试用例目录，不是已编译程序或已通过测试的实现。

本文覆盖转换引擎、插件、命令行及本地测试。现有阅读器产品不重写；不重新引入 Mammoth 正文转换加公式旁路；不将“完成本地转换测试”表述为“所有浏览器和 EPUB 阅读器显示均已验证”。

---

## 1. 目标、约束与支持边界

### 1.1 交付目标

实现 DOCX → 带源样式的 Pandoc AST → 外部样式插件 → HTML / EPUB 3。保留原有学术文档结构，补齐文字字体、相对字号、文字颜色、主题相关信息、高亮与常用纯色文字底纹。

同一个补丁集、插件与测试语料用于以下产物：

| 产物 | 本期要求 |
| --- | --- |
| `pandoc.wasm` | 首要产物；同一 SHA-256 的文件用于本地执行与浏览器分发 |
| 本地 WASM 启动器 | 在 macOS arm64 优先打通；Windows / Linux / macOS x64 使用相应宿主运行时 |
| macOS arm64 原生 CLI | 辅助调试、上游测试和原生/WASM 差异测试，不替代 WASM 验收 |
| macOS x64、Linux、Windows 原生 CLI | 同源构建矩阵；对外发布某平台前必须执行该平台冒烟测试 |
| 浏览器适配包 | 提供同一 WASM、Lua、CSS 资源及无 DOM 的转换协议；本任务不启动浏览器验收 |

WASM 文件不是 macOS 的 Mach-O 可执行文件。本地启动器负责调用 WASI 运行时；不为 macOS 另造一份“测试专用 WASM”来代替生产文件。原生 CLI 则是分别构建的本机可执行文件。

### 1.2 硬性约束

| 编号 | 要求 | 验收证据 |
| --- | --- | --- |
| C01 | 不修改通用 Pandoc CLI 参数解析器 | 补丁路径审计；业务参数只在 Wrapper 注册 |
| C02 | 不修改公共 `pandoc-types` 定义 | 复用现有 Attr / Meta；补丁审计 |
| C03 | 不重写 HTML / EPUB Writer、公式或表格解析器 | 调用既有入口并执行回归测试 |
| C04 | Reader 不输出 CSS，也不计算 em/rem | 补丁中无业务字号/颜色映射规则；职责审查 |
| C05 | 增强模式默认关闭 | 同版本、同选项下，关闭后的语义 AST 与上游一致 |
| C06 | 所有正式规则存在版本号 | 构建、源数据协议、插件、profile、CSS、测试基线分别可追踪 |
| C07 | 不依赖浏览器测试 | 测试命令不拉起 Chrome、Safari、Playwright、Puppeteer 或隐含的无头浏览器 |
| C08 | 不使用原生结果冒充 WASM 结果 | 每份报告包含引擎类型、WASM hash、运行时版本和实际命令 |
| C09 | 用户文档只在本地处理 | 不自动上传 DOCX、解包内容、图片、日志或路径；不修改源文件 |
| C10 | 不静默丢失 | 不支持、无法确定、损坏和降级分别有可追踪诊断 |
| C11 | 不无限扩大来源定位需求 | 同输入与同版本下可重复；不承诺任意编辑或上游升级后 ID 永久不变 |
| C12 | 不默认重新造图表和旧公式解析器 | OLE/MTEF、SmartArt 等先检测，复用可用回退并报告限制 |

“最小补丁”指修改职责与上游耦合最小，不承诺只改几十行。为了避免省略继承上下文，允许新增隔离的采集模块；禁止为满足行数指标而把采集逻辑塞进一个不可维护的大函数。

### 1.3 P0 与 P1

| 能力 | P0：首版必须 | P1：另行增强 |
| --- | --- | --- |
| 字体 | ascii / hAnsi / eastAsia / cs、对应主题引用；中文/拉丁混排规则；安全回退 | 全部复杂文字与 Office 字体替代细节 |
| 字号 | `sz` / `szCs` 原值；有效字号；指定/自动正文基准；相对输出；关闭模式 | 特殊文字效果和完整字体度量仿真 |
| 颜色 | RGB、主题色、tint/shade、auto、缺失值；原色与 reader 主题策略 | 任意 DrawingML 颜色效果 |
| 背景 | 高亮及常用 run 纯色底纹；缺失/显式清除区分 | 复杂底纹图案、全部表格外观 |
| 样式上下文 | docDefaults、段落/字符样式、basedOn、主题、设置、常用表格条件文字格式 | 未覆盖的 Office 扩展规则 |
| 学术结构 | 对上游已有公式、表格、脚注、列表、链接、题注能力做不退化验收 | 新增完整引文编辑、修订审阅 UI |
| 特殊对象 | 对无法转换对象盘点、告警、定位、受控降级 | 完整 OLE/MTEF 或 SmartArt 渲染 |
| 格式范围 | 常规 DOCX；Strict/加密/损坏文件明确识别与报告 | 二进制 DOC、DOCM 执行、自动 OCR |

表格条件样式在本期主要用于确定单元格文字的字体、字号和颜色，不据此承诺完整表格边框、列宽和排版还原。未覆盖条件至少必须保留源规则并产生告警，不能把“未解释”伪装成“没有样式”。

---

## 2. 技术依据与关键纠正

Pandoc 3.11 源码中的 DOCX `RunStyle` 尚未完整承载本任务需要的普通文字字体、字号和前景色；已有 `styles` 扩展不能等同于完整源样式捕获。[S01][S02]

只处理已经生成的 AST 的 Filter 无法从 `Str "Hello"` 恢复被 Reader 丢弃的原始字号。但“所有外部方案绝对不可能”也不准确：Pandoc 支持 Lua 二进制自定义 Reader；外部工具也能重新解析 DOCX。这里不选这些路线，是为了避免维护第二套 OOXML 结构解析器或脆弱的内容对齐算法。[S03]

本方案的必要补丁范围是：**在继续复用官方 DOCX Reader 的前提下，增加可开关的源属性捕获与上下文导出。**

Pandoc 的 WASM 构建已启用 Lua，并禁用 HTTP；上游存在 `make pandoc.wasm` 构建目标。构建还涉及交叉编译依赖和 Lua 异常处理兼容性，不能只检查 WASM 能显示版本号。[S04][S05]

上游记录过同一 WASM 在 JavaScript 环境可运行、在 Wasmtime 因异常处理编码失败的问题。因此必须锁定并实测“GHC/WASI + Lua + wasm-opt + 运行时”组合，不依据“都是 WASM”推断兼容。[S06]

---

## 3. 总体架构

```text
DOCX bytes
   │
   ├── Wrapper：容器安全预检、资源预算、配置与作业目录
   │
   ▼
官方 Pandoc + 可开关的最小 DOCX 采集补丁
   │
   ├── 标准文档节点：Header / Para / List / Table / Math / Note ...
   ├── run 级 Attr：源属性、源引用、上下文引用
   ├── 文档级 Meta：默认值、样式图、主题、设置、条件规则
   └── 媒体资源
   │
   ▼
只读 Source Bundle：enriched AST + media + source manifest
   │
   ▼
Lua 插件
   ├── schema 校验与配置读取
   ├── OOXML 有效样式解析
   ├── 字体 / 颜色 / 相对字号策略
   └── normalized AST + styles.css + diagnostics
   │
   ├── 官方 HTML Writer → HTML + CSS + 图片
   └── 官方 EPUB Writer → EPUB 3 + CSS + MathML + 图片
```

生产只生成实际需要的格式；测试生成 HTML 和 EPUB 两种。一次导入只解析一次 DOCX，两个输出共享来源 AST 与资源。不强制走 HTML → EPUB 二次解析；不同显示 profile 可以从同一个 Source Bundle 派生不同规范化结果，不重读 DOCX。

### 3.1 模块职责

| 模块 | 负责 | 禁止 |
| --- | --- | --- |
| Reader Capture | 提取值、区分缺失/显式值、保存关联和样式上下文 | 选择正文基准、计算有效 CSS、根据 HTML/EPUB 分支 |
| Lua Resolver | 解释样式继承、主题引用与显式覆盖，输出有效值与 provenance | 再次解压并重建整份正文、按文本模糊匹配 run |
| Lua Policy | 字号比例、字体映射、颜色/高亮策略、CSS 去重 | 改写数学语义、列表编号或脚注内容 |
| Wrapper / Runner | 参数、沙箱、版本、流水线、文件和诊断 | 用系统 `pandoc` 隐式替代 WASM |
| 官方 Writer | HTML/EPUB 结构与打包 | 本期不增加格式专属源码补丁 |
| Test Harness | 独立预期、差异、资源、安全与升级验证 | 自动将实际输出覆盖金样 |

同一条继承或颜色算法只保留一份生产实现，首选 Lua；TypeScript 只编排，不再复制一套 Normalizer。若后续需把某个计算移至其他语言，须先明确唯一真源和跨语言一致性测试，不能长期维护两份自由演化的策略。

### 3.2 Reader 开关

拟新增可关闭的格式扩展：

```text
-f docx+docx_style_data
```

`docx_style_data` 是本项目拟添加的扩展名，需在扩展注册与 DOCX Reader 中接线，默认关闭；没有这个补丁的官方 Pandoc 不识别它。需要保留 Word 自定义样式名称时，可以再显式组合 `+styles`，但不能以它替代本扩展。

业务选项 `--preserve-font` 等由 Wrapper 解析。当任一捕获能力需要开启时，Wrapper 添加 Reader 扩展；所有增强关闭时，不添加扩展，也不运行样式插件。

`-M docx-preserve-font=true` 等只用于 Filter 策略，不作为 Reader 捕获开关。不能假定命令行文档 metadata 已进入 `ReaderOptions`，也不能把开启 Filter 等同于开启采集。

验收必须包含四组：扩展关闭；扩展开启不运行 Filter；扩展开启并运行 Filter；使用未打补丁引擎请求增强。最后一种必须明确失败，不能静默输出丢失样式的结果。

---

## 4. 源数据协议

### 4.1 协议基本规则

协议名：`docx-style-source`。版本起点：`1.0`。这是项目版本，不等于 Pandoc JSON AST 的 API 版本；两者都写入产物清单。

优先使用现有 Pandoc Attr 与 MetaMap / MetaList / MetaString 承载，不修改 `pandoc-types`。整数源值可以用明确单位的字符串保留；不得把 JSON 数值硬塞进不支持的 Meta 类型。

每个参与样式解析的保留文字片段，都必须能关联到直接属性及继承上下文。**只有 inherited 样式、没有直接 `rPr` 的 run 也不能漏掉。** 不允许用“只给有颜色标签的 run 加 Span”代替完整采集。

示意 AST：

```haskell
Span
  ( ""
  , ["docx-source-run"]
  , [ ("data-docx-rid", "r000017")
    , ("data-docx-context", "ctx000003")
    , ("data-docx-font-ascii", "Times New Roman")
    , ("data-docx-size-hp", "24")
    , ("data-docx-color", "FF0000")
    ]
  )
  [Str "Hello"]
```

这里 `24` 是原始半磅值，不是 24pt，更不是 1.2em。有效字号与最终 CSS 由 Filter 后续生成。[S07]

### 4.2 run 属性

| 字段组 | 采集内容 |
| --- | --- |
| 来源 | rid、part、所在正文/注释/表格上下文引用；必要的 XML 路径或序号 |
| 字体 | ascii、hAnsi、eastAsia、cs、各 theme 属性、hint、相关语言与 cs/rtl 状态 |
| 字号 | sz、szCs 的原始字面值和单位；非法值的诊断引用 |
| 前景色 | val、themeColor、themeTint、themeShade；显式 auto 独立表示 |
| 高亮 | 值、缺失、显式 none |
| 底纹 | val/fill/color 与相关主题属性；不支持图案仍保留原声明 |
| 样式关联 | 字符样式 ID、段落上下文、适用表格/编号上下文 ID |

一个 Word run 可为不同文字类别指定不同字体，不能只保留一个 `font-family` 字符串。[S08]

### 4.3 文档级上下文

至少保留以下经过结构化、去重的源数据：

- `docDefaults`；段落/字符样式 ID、名称、类型、basedOn、linked，以及相关 rPr；标识未定义或循环引用。
- 主题字体/色板、必要的颜色映射与主题语言设置；按 OOXML 关系定位部件，不假定所有相关文件固定命名。
- 段落的样式引用、表格/单元格上下文、适用的条件标志及样式定义；保留表格网格坐标和合并上下文，供已有结构解析结果与字体条件规则关联。
- 编号关联与编号级别样式的作用域；不得把编号符号自己的 `lvl/rPr` 错用到整段正文。

原始节点值和语义上下文都属于捕获职责；“如何按继承规则得到最终值”属于外部 Resolver。已有 Pandoc 粗斜体等处理继续保留，插件不重新实现所有 OOXML toggle 规则。

不要把 `styles.xml` / `theme.xml` 全文复制到每一个 Span。相同声明允许以引用去重；源数据体积与 run 包装数量必须纳入性能测试。

### 4.4 状态与溯源

缺失、自动、显式清除、无法解析必须区分。例如：

```text
missing           当前层没有声明，继续查找适用来源
rgb(FF0000)       明确 RGB
color(auto)      明确自动色，不能被当成“未声明”
highlight(none)  明确清除高亮
unresolved(...) 有源声明，但本版本无法可靠解释
```

Resolver 的调试输出至少包含 `source`、`effective`、`provenance`、`warnings`。`provenance` 逐属性记录来源，例如字符样式、段落样式或直接格式，不能只给整个 run 一个笼统来源。

生产 HTML 不泄漏完整源 XML、内部路径、作者信息和调试 Meta。最终保留的 ID 与样式类必须经过明确白名单。

### 4.5 文档结构不能因包装而变化

新增 Span/Meta 可能影响上游的相邻文字合并、标题识别和题注关联。采集补丁必须审查实际插入位置，避免在语义识别之前增加会改变匹配结果的包装。

核心性质：

```text
erase_source_annotations(enhanced_read(docx))
    ≡ semantic_normalize(upstream_read(docx))
```

比较只移除本项目明确新增的注解与无意义相邻文字切分，不移除 Math、Note、链接目标、列表起始编号、合并单元格、原有 Span 属性或自定义样式。不能通过“过度规范化”隐藏回归。

---

## 5. Lua 插件设计

### 5.1 文件划分

```text
filters/
├── docx-style.lua              # 单一入口
├── lib/schema.lua             # 源协议与版本校验
├── lib/resolve.lua            # 有效样式、继承与来源
├── lib/theme.lua              # 主题字体与颜色
├── lib/font.lua               # 字体输出策略
├── lib/size.lua               # 正文基准、字号比例
├── lib/color.lua              # 前景色、高亮、底纹策略
├── lib/css.lua                # 安全 CSS 序列化与去重
└── lib/diagnostics.lua         # 结构化诊断
```

库加载必须相对于入口脚本定位，不能依赖开发者当前工作目录。所有生产逻辑只使用锁定 WASM 中可用的 Lua/Pandoc 能力，不依赖本机外部 Lua 模块或系统命令。[S05][S09]

入口显式按阶段执行。可以在 `Pandoc(doc)` 入口中先读取 Meta，再遍历正文；不要依赖未验证的回调遍历顺序，把 `Span` 处理建立在“Meta 回调一定先执行”的假设上。

### 5.2 有效样式 Resolver

输出的是 OOXML 支持范围内的有效属性，不是最终 CSS。必须有单独的属性优先级决策表、缓存和循环检测。

需要处理：文档默认、适用的表格文字规则、段落样式链、字符样式链与直接格式。不同属性和作用域分别解释，不使用一个通用浅对象合并函数套所有规则。[S10]

特别约束：

1. `pPr/rPr` 属于段落标记格式，不能无条件套给整段文字；文档中段落样式定义的 rPr 是另一回事。[S11]
2. `linked` 不等于 `basedOn`；样式名称不等于稳定 ID；不存在的父样式不能导致递归挂起。
3. 编号符号的字体和字号不污染正文；不把公式内部结构误当普通 run 套用全部文字策略。
4. 常用表格条件规则覆盖整表、首末行、首末列、条纹、四角和直接覆盖；对合并单元格、嵌套表格必须用准确上下文，不通过 CSS nth-child 猜 Word 逻辑。
5. 不完整覆盖的规则保存源声明、记录 unsupported/unresolved；严格模式失败，宽松模式降级并说明。

### 5.3 字体策略

提供 `source`、`reader` 两种模式。source 尽量保留指定字体名称及受控映射；reader 不强制原字体，由阅读器控制。

中文和拉丁混排不能简单认为“将两种字体写到同一个 CSS 列表就能按中西文分别选用”。需要按支持的字符/脚本规则输出合理片段；不能拆散字素、组合符、emoji 或复杂文字整形单元。字体切分不得更改原字符序列和链接范围。

字体名称必须通过 CSS 字符串序列化与转义；不允许源字体名注入 `url()`、额外声明或选择器。保留字体名不等于具备字体文件。本期不自动复制系统字体、不默认提取分发嵌入字体。

本地测试验证源值、字体类别选择、类与回退规则；没有渲染引擎时不得声称验证了实际缺字回退、字形或跨设备视觉一致性。

### 5.4 相对字号

#### 5.4.1 三层值

```text
source size：24 half-points
    ↓ 单位换算
effective size：12pt
    ↓ profile：正文基准 10pt
relative ratio：1.2
    ↓ 目标 CSS 上下文
1.2rem 或按实际父级字号计算的 em
```

半磅换算属于数值解析；正文基准与比例策略必须在 Filter。禁止 Reader 写入 `font-size:1.2em`。

#### 5.4.2 正文基准

优先级：显式参数 → profile 指定值 → auto。auto 在主文档普通正文中按有效字符权重估计主要字号，排除标题、脚注、题注、公式、代码及表格等干扰候选；并记录算法版本、候选分布与置信度。

不能按 run 个数统计；不能取第一段、最大字号或封面字号。合法候选不足时，优先使用可解析的正文默认样式，再使用 profile 明确的回退值，并产生 `BASE_SIZE_FALLBACK`。猜测值不得写回 source。

对自动推断算法建立变形测试：只拆分 run、不修改正文内容和有效格式，推断结果必须不变。新增一个超大封面标题不能改变正文基准。

#### 5.4.3 两种缩放契约

| 模式 | 使用条件 | 计算 |
| --- | --- | --- |
| `root-rem` | 阅读文档独立，宿主控制该文档 html 根字号 | 当前字号 / 文档基准字号 |
| `container-em` | 宿主控制正文容器；需与生成 DOM 和基础 CSS 配套 | 当前字号 / 输出节点实际父级有效字号 |

`rem` 相对于根字号，`em` 在 font-size 上相对于父字号；仅修改 body 不保证 rem 跟随。[S12]

必须覆盖嵌套反例：正文 12pt、标题 18pt、标题内片段仍 18pt，最终应为正文 1.5 倍，不是 2.25 倍。标题内 12pt 片段在 18pt 父级下应为 2/3em。

Writer 生成的 h1、table、small、sup、sub 等可能具有自身样式。插件要与一份锁定基础 CSS 协同定义有效继承上下文，不能把 OOXML 父级直接当成输出 DOM 父级。仅对项目受控的字号继承子集做数值验证，不宣称实现完整 CSS 布局引擎。

上下标要避免“源字号缩小一次，sup/sub 默认再缩一次”的错误。优先在保留语义的外层应用 run 样式；MathML 的内部脚本缩放继续由数学结构负责。不得全局给 math 的每个子元素强制字号。

相对输出默认不用固定 pt/px、`!important` 或 transform 缩放文本。允许显式 `absolute` 调试模式，但不能将其作为可重排阅读默认模式。

### 5.5 前景色、主题色、高亮与底纹

解析 RGB 与主题引用时按已核实的 OOXML 规则处理，并保留 val、themeColor、tint、shade 等原始字段。不能采用未经核对的简单 RGB 插值代替规范变换。[S13]

提供 `source` 与 `reader` 模式。source 保留显式源颜色；reader 允许统一正文配色；自动色根据阅读主题的正文前景色解析，不固定黑色。

显式 auto 可能覆盖继承的红色，不能总是输出 `inherit`。必须区分“继承父级颜色”和“回到阅读主题的自动前景色”。源色、解析后的颜色和主题适配后的颜色分别记录。

高亮与底纹分别存储、分别计算；有高亮时按既定规则叠加，显式 none 必须阻断不应继续继承的背景。主题缺失时采用可说明的回退；不能静默设黑。

不对整个阅读区使用 invert/filter 反色；不得连带反转图片。颜色策略不承诺修复所有公式内部源着色。

### 5.6 CSS 与幂等性

相同规范化样式去重为稳定类名，例如对经过排序的 canonical style 计算 hash；发生冲突时校验完整内容。类名、CSS 声明顺序与格式固定，便于跨引擎比较。

`normalize(normalize(A, P), P)` 不应继续新增 Span、重复 CSS 或重复乘字号。若使用已规范化数据切换策略而缺失必要源信息，应要求从原始 Source Bundle 派生，不能反推来源。

Normalizer 输出 JSON 时 `FORMAT` 是 `json`，不是最终 HTML/EPUB。目标 profile 必须经显式配置传入，不能仅根据 `FORMAT` 决定输出规则。

---

## 6. Wrapper 与转换流水线

### 6.1 对外命令

以下命令是本项目的验收接口，需在实现后可实际执行：

```bash
pandoc-plus input.docx \
  --engine=wasm \
  --preserve-font \
  --preserve-color \
  --preserve-font-size \
  --docx-size-mode=relative \
  --docx-scale-profile=root-rem \
  --docx-base-size=12pt \
  -o output.html

pandoc-plus input.docx \
  --engine=wasm \
  --profile=epub \
  --preserve-font \
  --preserve-color \
  --preserve-font-size \
  --preserve-highlight \
  --report=output.report.json \
  -o output.epub
```

兼容用户此前命名习惯的别名：`--docx-font`、`--docx-color`、`--docx-size` 分别对应三个 preserve 选项。只保留一组内部字段，别名不能形成第二套逻辑。

可配置项目：profile、基准字号、relative/absolute/off、root-rem/container-em、source/reader 字体与颜色、主题解析、高亮/底纹、strict、输出格式、报告、临时目录和资源预算。

优先级：显式 CLI → 用户 profile → 内置 profile。配置采用 schema 校验；未知字段、非法单位、负字号、重复冲突参数不静默忽略。普通 Pandoc 参数只通过明确白名单或分隔参数通道转发，不能覆盖内部 Reader、Filter、资源路径和输出沙箱。

### 6.2 三阶段内部执行

工作目录是单作业暂存目录；插件及输入被复制或受控挂载到目录中。使用本地 WASM 启动器执行以下等价流程：

```bash
# 阶段 A：DOCX 只读一次，保留 source AST 和媒体。
pandoc-wasm-run -- \
  input.docx -f docx+docx_style_data -t json \
  --extract-media=assets -o source.json

# 阶段 B：使用同一份外部 Lua 插件，生成规范化 AST、CSS 和诊断。
pandoc-wasm-run -- \
  source.json -f json -t json \
  --lua-filter=plugins/docx-style.lua \
  -M docx-preserve-font=true \
  -M docx-preserve-color=true \
  -M docx-preserve-size=true \
  -M docx-scale-profile=root-rem \
  -M docx-target-family=html-epub \
  -M docx-style-css=styles.css \
  -M docx-style-report=style-report.json \
  -o normalized.json

# 阶段 C1：资源和 CSS 已存在，再交给上游 Writer。
pandoc-wasm-run -- \
  normalized.json -f json -t html5 -s \
  --math-method=mathml --css=styles.css \
  --resource-path=. -o output.html

# 阶段 C2：同一 normalized AST 与同一媒体集合输出 EPUB。
pandoc-wasm-run -- \
  normalized.json -f json -t epub3 \
  --math-method=mathml --css=styles.css \
  --resource-path=. -M title=Document -o output.epub
```

`pandoc-wasm-run`、`docx_style_data` 及 `docx-*` metadata 是拟实现接口；其余 Pandoc 命令形态按锁定 3.11 验证。不得直接复制命令到未打补丁的官方 Pandoc 后宣称可用。

EPUB 标题、语言等来自用户配置或正常文档 metadata；上面的 Document 只是命令示例。不可将所有文件的书名实际写成该固定值。

### 6.3 资源契约

JSON AST 不是媒体字节容器。跨进程或多次 WASM 调用时必须显式保存并恢复图片和 CSS，不能依赖上一个实例残留的内存媒体表。[S14]

Source Bundle 至少含：source.json、media manifest、媒体字节、source hash、协议/构建版本；Normalized Bundle 至少含：normalized.json、styles.css、diagnostics、来源/资源引用。

EPUB 不允许残留宿主绝对路径、临时目录、`file://`、`blob:` 或失效引用。HTML 默认交付相对资源目录；自包含 HTML 可作为明确配置，不默认把大文件全部 base64 化。

输出采用临时文件加成功后原子替换，失败不留下被误认为成功的空 EPUB。禁止覆盖输入 DOCX。报错时保留经脱敏的诊断；保留完整临时内容须由显式本地调试选项控制。

---

## 7. 本地 WASM 运行程序

### 7.1 运行路径

```text
pandoc-plus / test harness
    ↓ 参数、预算、隔离目录
pandoc-wasm-run
    ↓
锁定版本的 Wasmtime
    ↓
发布目录中同一份 pandoc.wasm
    ↓
Lua Filter + 虚拟/预开放文件系统
```

Wasmtime 能执行 WASI 命令模块，并把 WASM 文件名后的参数传给程序；运行时的目录参数必须放在 WASM 文件名之前。[S15]

最小人工诊断形态：

```bash
# 可独立检查版本；这不是完整验收。
wasmtime run ./dist/pandoc.wasm --version

# 只在专用 scratch 目录操作，不将 home 或整个项目仓库开放给来宾。
cd /absolute/path/to/scratch
wasmtime run --dir=. /absolute/path/to/dist/pandoc.wasm \
  input.docx -f docx+docx_style_data -t json -o source.json
```

实际 Runner 负责定位固定引擎、设置权限和沙箱；用户不必每次手工拼路径。Wasmtime CLI 的普通 `--dir` 不应被宣传成细粒度只读挂载：要么只挂载可丢弃的暂存副本，要么用运行时 API 显式设置输入/输出权限。

### 7.2 必须交付的行为

| 功能 | 要求 |
| --- | --- |
| 引擎定位 | 使用显式 dist/manifest，校验 SHA-256；不查询 PATH 后偷偷回退 |
| 模块能力 | 校验命令入口与 WASI imports；不把 Node 或浏览器专属 import 视为自动可用 |
| 参数 | 数组方式启动子进程，不拼接 shell；正确处理中文、空格和 Unicode 路径 |
| 文件系统 | 每作业独立，插件依赖与资源路径完整；拒绝越界读写 |
| 二进制 | EPUB 使用文件或二进制流；stdout/stderr 不污染二进制结果 |
| 取消/超时 | 终止来宾、回收目录、输出结构化原因，下一作业仍可运行 |
| 故障区分 | 区分无效输入、插件错误、WASM trap、运行时不兼容、超预算 |
| 缓存 | 可缓存编译模块；每个独立命令使用新实例，避免重复调用已结束的 `_start` |
| 证据 | 记录运行时版本、wasm hash、插件 hash、profile hash、执行阶段与退出码 |

不依赖 WASM 内启动外部进程、在线下载或 HTTP 请求。EPUBCheck 由本地宿主测试程序调用，不在 Pandoc WASM 里尝试启动 Java。

### 7.3 可选本地 JS 适配检查

浏览器未来使用的无 DOM 文件系统/参数适配层，可在本地 Node.js/V8 环境做契约测试；但这不取代 Wasmtime 主门禁，也不引入浏览器。不要假定 Node 自带 WASI 对任意模块都兼容，应按实际 imports 和锁定版本验证。

不启动浏览器的代价需公开：当前能证明转换核心、CSS 数据、EPUB 结构和资源正确；不能证明 Safari/Chrome 的实际字体回退、MathML 像素排版或第三方 EPUB 阅读器覆盖 CSS 的行为。报告对此使用 `not-evaluated`，不得用测试 mock 宣称视觉通过。

---

## 8. 开发任务拆分

每个任务必须同时提交实现、测试、诊断示例和文档；不能最后统一“补测试”。

### DEV-00：版本审计与基线冻结

工作：确认现有仓库、输入输出模块和生产分发方式；固定 Pandoc commit、GHC/WASI、Cabal index-state 与解析计划、texmath、pandoc-types、Lua、wasm-opt、Wasmtime、Node、EPUBCheck。生成 `build-lock.json` 和来源清单，不使用 main/latest 自动构建。

交付：ADR-001、依赖锁、许可证清单、上游干净工作树和原始无增强基准输出。

验收：可在新环境重建相同依赖图；记录所有未锁定项并阻止正式发布。不得把待填写的 commit 或工具版本当成完成。

依赖：无。

### DEV-01：先打通本地 WASM 最小闭环

工作：从上游构建 WASM，建立 `pandoc-wasm-run`；执行 DOCX→JSON、Lua→JSON、HTML、带 MathML 与图片的 EPUB，并实际触发一次 Lua 错误检查异常路径。

交付：Runner、runtime-probe、最小综合 fixture、完整阶段产物。

验收：`--version`、模块 imports、Lua 库加载、文件读写、错误传播、CSS 与 EPUB 打包都通过；不启动浏览器。

依赖：DEV-00。该任务未通过前，不扩大 Reader 补丁。

### DEV-02：协议与增强开关

工作：定义 `docx-style-source/1.0`、字段单位、状态、上下文引用和版本兼容策略；实现 `docx_style_data` 扩展注册与 Reader 开关。

交付：schema、字段字典、最小 raw AST 金样、能力握手测试。

验收：关闭时不生成扩展数据；开启时没有直接 rPr 的继承文字仍有上下文；错误引擎/协议明确失败。

依赖：DEV-01。

### DEV-03：Reader 源属性与上下文采集

工作：在 DOCX Reader 内新增隔离 Capture 模块；读取 run 原值、docDefaults、样式图、主题、必要设置以及表格/编号作用域。覆盖主文档、表格、脚注/尾注和上游保留的修订范围。

交付：可独立回退的源码补丁；字段保留与对象来源报告。

验收：无 CSS / 相对字号 / 业务字体规则；字段与源 XML 精确一致；注解移除后结构与上游等价；不因包装损坏书签、超链接、公式或题注。

依赖：DEV-02。

### DEV-04：Lua 样式 Resolver

工作：实现逐属性继承、主题、显式清除、条件文字样式、缓存与循环限制；将 provenance 和 unresolved 信息写入报告。

交付：resolve/theme 模块、优先级规则表、独立数值预期与反例测试。

验收：直接/继承样式结果一致；段落标记和编号符号不外溢；缓存跨文档隔离；缺失主题不伪造成功。

依赖：DEV-03。

### DEV-05：字体与颜色插件

工作：字体槽位选择、source/reader 策略、CSS 安全序列化、主题色变换、auto、高亮和纯色底纹。

交付：模块、默认映射、可覆盖配置、支持矩阵。

验收：中文/拉丁混排数据正确、字符序列不变；显式源色不擅改；恶意字体名不能注入 CSS；无私自嵌入字体。

依赖：DEV-04。

### DEV-06：相对字号与基础 CSS

工作：显式/自动基准、按字符权重估计、root-rem/container-em、上下标与标题/table 样式互动、CSS 去重。

交付：字号算法说明、基础 CSS、比例/置信度报告、尺寸金样。

验收：四种根字号下比例正确，嵌套无二次乘法；拆 run 不改变 auto 结果；不通过固定 px 或 transform 掩盖问题。

依赖：DEV-04，可与 DEV-05 并行。

### DEV-07：Wrapper、Profile 与错误模型

工作：参数解析、别名、schema、优先级、三阶段编排、严格/宽松模式、转换清单。

交付：`pandoc-plus`、academic/web/epub profile、帮助文本、退出码文档。

验收：未知参数报错；增强关闭正确绕过；metadata 不冒充 Reader 开关；配置污染不能改写内部协议字段。

依赖：DEV-02、DEV-05、DEV-06。

### DEV-08：输出与媒体资源

工作：Source/Normalized Bundle、媒体 hash、CSS 路径、官方 Writer 调用、EPUB 资源检查与输出事务。

交付：HTML 资源包、EPUB、media manifest、diagnostics、schema/build manifest。

验收：JSON 中转不丢图片；EPUB 无越界路径或 blob 地址；所有图片/链接有目标；XHTML MathML 命名空间与章节资源属性正确。

依赖：DEV-07。

### DEV-09：不支持内容盘点与安全防护

工作：受限 ZIP/XML 预检、可见内容盘点、OLE/MTEF/图表等检测、隐私策略；在不重写 Reader 的前提下关联来源和警告。

交付：安全预算、诊断代码、可见降级策略、恶意测试语料。

验收：失败不静默跳过；不自动 OCR、不上传、不修改原文件；审查模式影响的内容按所选策略计数。

依赖：DEV-01、DEV-03；可并行。

### DEV-10：自动化测试框架与 fixture 工厂

工作：根据第 10–12 节生成微型 OOXML、冻结作者金样、建立 expected.json、执行分层断言与差异报告。

交付：测试框架、fixture 构造器、测试目录、断言实现、JUnit/JSON 报告。

验收：测试失败能定位具体字段/对象；expected 不由被测转换器自动生成；全部 P0 用例可在本地 WASM 执行。

依赖：DEV-01，后续随功能持续扩充。

### DEV-11：用户真实目录批测

工作：实现只读递归扫描、hash 去重、受控并发、断点续跑、逐文件诊断和失败重放；通过 CLI 指定真实语料目录。

交付：`scripts/test-corpus.mjs`、私有报告和失败归档清单。

验收：目录不存在明确错误；测试前后源文件 hash 不变；跳过项有原因；没有真实目录时报告 `not-run`，不能报告“全通过”。

依赖：DEV-08、DEV-09、DEV-10。

### DEV-12：性能与本地兼容性

工作：测试最终优化 WASM，分离冷启动编译、热执行、峰值 RSS、WASM 内存、AST/输出体积；覆盖大量 run、小文件批量、长样式链和图片密集文档。

交付：基准机器说明、S/M/L 语料和结果、已冻结回归阈值。

验收：相对同版本基线无未经说明的退化；超限能终止且后续任务可恢复；不以原生速度替代 WASM 速度。

依赖：DEV-08、DEV-10。

### DEV-13：上游升级、发布和回滚

工作：维护最小补丁队列、路径预算、全新工作树重放、四象限差异测试、同源跨平台构建与来源证明。

交付：upgrade/release/rollback 脚本、升级演练报告、同 hash 运行证据。

验收：完成至少一次已知相邻上游版本到当前版本的演练；新增差异必须人工分类；不能靠批量刷新金样通过。

依赖：全部 P0 任务。

---

## 9. 构建、补丁治理与上游升级

### 9.1 仓库布局

```text
pandoc-plus/
├── upstream/                     # 干净的上游镜像或 submodule
├── patches/
│   ├── series
│   ├── 0001-docx-style-extension.patch
│   ├── 0002-docx-source-capture.patch
│   └── 0003-docx-source-tests.patch
├── filters/                      # 外部生产规则
├── profiles/                     # academic / web / epub
├── packages/
│   ├── cli/                      # pandoc-plus
│   ├── wasm-runner/              # 本地 WASI 启动器
│   └── conversion-contract/      # 无 DOM 的文件/参数协议
├── scripts/                      # build / probe / test / upgrade
├── tests/
│   ├── fixtures/                 # 合成样本
│   ├── authored/                 # 获授权、审核后的作者金样
│   ├── expected/                 # 独立预期
│   ├── golden/                   # 已审查结构基线
│   ├── unit/
│   ├── wasm/
│   ├── epub/
│   ├── security/
│   └── performance/
├── dist/                         # 构建产物与 SHA-256 清单
├── test-results/private/          # gitignore，用户真实文件
└── docs/                         # ADR、协议、支持矩阵、升级记录
```

目录可适配现有仓库，不以重构整个项目为前提。

### 9.2 补丁允许范围

优先只触及 DOCX Reader/Parse/Styles、新增隔离 Capture 模块、扩展注册、必要模块清单与测试。实际路径由锁定版本确认，不要求强行维持某个函数签名。

不修改通用 HTML/EPUB Writer、texmath、公共 AST、CLI 业务参数表。确实需突破边界时先提交 ADR，写明为何外部层无法实现，并新增升级成本评估。

CI 输出修改文件数、生产代码 diff、补丁行数和冲突点。以白名单和职责审查控制范围，不设不切实际的“必须少于 100 行”。

### 9.3 构建

上游真实构建入口是：

```bash
make pandoc.wasm
# 开发时可跳过 wasm-opt；正式验收仍需跑最终优化产物。
make pandoc.wasm OPTIMIZE_WASM=0
```

该目标包含 Cabal 更新动作，因此“调用同一个 make 目标”并不自动等于依赖已锁定。构建脚本必须固定 index-state、解析计划及相关 Git 依赖，受控填充缓存，再验证实际依赖与 lock 一致。[S04][S05]

发布清单记录：Pandoc tag/完整 commit、补丁 hash、构建工具版本/flags、源码与依赖、WASM imports/features、最终 WASM hash、插件/profile/CSS hash、EPUBCheck 版本。发布前验证优化没有破坏异常处理与 Lua 行为。

浏览器包可以提供 gzip/brotli 压缩传输；“同一份 WASM”以解压后字节 hash 相同为准，不比较传输压缩包的 hash。

### 9.4 正确的补丁重放流程

只采用一种主流程：**在干净上游工作树上重放 patch series。** 不先 rebase 一个已携带补丁的分支，再重复 git apply 同一补丁。

升级步骤：取得候选 tag → 记录完整 commit → 建立新临时工作树 → 按 series 重放 → 构建 → 上游测试 → 增強测试 → WASM 回归 → 差异审查 → 发布/回滚。

脚本应提供 `check-upgrade --from=<locked> --to=<candidate>`。补丁已应用、基础版本不匹配、工作树不干净或冲突时明确失败。禁止自动 resolve 后静默继续。

四象限比较：旧上游/旧补丁、新上游/新补丁。分开判断上游本身的结构变化与本项目引入的变化；补丁能干净应用不是升级成功的充分条件。

---

## 10. 测试方法与分层门禁

### 10.1 测试执行环境

所有自动化在本机命令行或不启动浏览器的 CI 环境执行。主门禁是 Wasmtime 执行 dist 中最终 `pandoc.wasm`。Haskell 原生单元测试保留，用来快速定位错误和运行上游套件。

EPUB 检查使用本地 EPUBCheck；HTML/XHTML、CSS、ZIP、JSON 使用本地解析库。EPUBCheck 是结构合规检查器，不是视觉或数学正确性证明。[S16]

### 10.2 分层测试

| 层 | 验证内容 | 执行方式 | 不能替代什么 |
| --- | --- | --- | --- |
| L0 | 工具链、imports、Lua/异常、文件系统 | 最终 WASM + 运行时 probe | 不能只看 --version |
| L1 | 源值、上下文、协议 | DOCX→raw JSON；独立 XML/manifest 断言 | 不能用最终 CSS 反推采集正确 |
| L2 | 继承、主题、来源 | Lua 入口处理手写 enriched AST | 不能与被测 resolver 共用预期算法 |
| L3 | 字号、字体、颜色、CSS | Lua + 本地 DOM/CSS 数据解析与数值模型 | 不能声称像素渲染通过 |
| L4 | 原功能不退化 | 上游/补丁开关/原生/WASM 差异 | 不能删除差异字段后强行通过 |
| L5 | HTML/EPUB 端到端 | 最终 WASM 完整流水线 + EPUBCheck | 不能只统计文件存在 |
| L6 | 真实语料与故障恢复 | 本地目录批测、失败重放、断点续跑 | 未运行真实语料不算通过 |
| L7 | 安全、性能、升级 | 恶意输入、预算、基准、补丁演练 | 不能用另一个 WASM 构建替代 |

### 10.3 三种测试材料

合成微型 DOCX：直接构造最小 OOXML 包，一项主要变量一个样本，字段和单位可审计。至少 50 份，不靠复制同一文件凑数。

受控作者金样：至少 10 份使用实际编辑器保存并审核的样本，包含学术混排、主题、表格、公式与脚注。可由作者人工准备，不要求测试机器自动控制 Word，也不要求安装浏览器。

用户真实文件：由参数指定本地目录；默认不上库、不上云。没有用户目录时，交付 `not-run` 状态与接入说明，不制造真实样本测试结果。

### 10.4 独立预期与差异策略

字号与直接色预期来自 fixture 设计中写明的数值；继承预期来自审查过的规则表。主题色采用独立计算或受控作者金样确认。不要让生产 resolver 同时生成 expected。

MathML 使用结构与表达式预期，例如分子、分母、上下标、矩阵行列；不把 texmath 自己往返一致当成唯一证据。

AST 比较保留语义顺序、链接目标、数学内容和编号等；DOM 比较允许属性顺序变化；EPUB 比较解包后的语义、资源与 CSS，不直接要求 ZIP 字节相同。构建产物 `pandoc.wasm` 则必须严格 hash 相同。

性能数据记录真实机器、冷/热条件、样本大小和分位数。首次完成基线后冻结门槛；建议同机中位耗时回归上限 20%、峰值内存回归上限 15%，小文件测量噪声需单独处理。这些是拟定门槛，不是已测性能承诺。

### 10.5 样本与预期文件

```text
fixtures/size-18pt-title.docx
expected/size-18pt-title.json
```

示例预期：

```json
{
  "id": "SIZE-03",
  "input": "size-18pt-title.docx",
  "profile": "root-rem",
  "baseSizePt": 12,
  "selector": {"sourceObjectId": "title-run"},
  "expect": {
    "sourceSizeHalfPoints": "36",
    "effectiveSizePt": 18,
    "relativeRatio": 1.5,
    "cssFontSize": "1.5rem",
    "semanticType": "Header"
  },
  "tolerance": {"ratio": 0.0001}
}
```

`sourceObjectId` 是 fixture 的稳定测试标签，通过样本 manifest 映射到 Reader 产生的来源引用；不能要求真实文件天然包含该 ID。真实文档用来源路径、上下文与文本摘要定位，避免用不稳定的第 N 个 Span 定位。

---

## 11. 关键端到端测试程序

### 11.1 运行命令

以下脚本必须由 DEV-10 / DEV-11 实现，不是当前已经存在的程序：

```bash
node scripts/build.mjs --target=wasm --mode=release
node scripts/runtime-probe.mjs --engine=wasm
node scripts/test.mjs --engine=wasm --suite=all
node scripts/test.mjs --engine=native --suite=upstream
node scripts/compare-engines.mjs --suite=regression

node scripts/test-corpus.mjs \
  --input-dir="/absolute/path/to/local-docx" \
  --engine=wasm \
  --outputs=html,epub \
  --profile=academic \
  --report-dir="./test-results/private" \
  --resume
```

测试启动时显示实际 hash、运行时和语料数量。对目录不存在、文件读取失败、全部跳过等情况返回明确非成功状态。

### 11.2 单文件检查顺序

检查输入签名与预算 → 生成独立内容盘点 → WASM 采集 → raw AST 断言 → WASM 执行 Lua → 有效样式与 CSS 断言 → WASM 输出 HTML 与 EPUB → 资源/链接检查 → EPUBCheck → 生成语义差异与诊断报告。

不以段落数必须完全等于 DOCX 节点数判定正确：上游可能拆分或合并结构。对已知 fixture 按预期映射验证；真实文档按内容盘点、支持范围和差异进行分类，不用粗糙 count 直接证明无丢失。

### 11.3 本地字号缩放检验

对 root-rem profile 采用根字号 12、16、20、24px 的数值模型：1.5rem 应分别得到 18、24、30、36px；0.875rem 应分别得到 10.5、14、17.5、21px。对 container-em 模式逐级计算父值，覆盖标题中同字号与缩小片段。

解析输出 CSS，验证不存在未授权固定字体大小、级联冲突或重复乘法；验证模型只覆盖项目发出的字号声明和基础 CSS。报告名称为“字号规则与继承数值验证”，不得写成“浏览器缩放渲染测试”。

### 11.4 EPUB 结构验收

检查 ZIP 的 mimetype 项、容器与 OPF、manifest/spine/nav、XHTML 语法与命名空间、章节 CSS 关联、所有内部链接目标、图片媒体类型和实际字节、MathML 对应资源属性、标题/语言/标识符。

运行锁定版本 EPUBCheck，要求零 error；warning 按维护的允许列表分类，出现新的 warning 阻断发布或需显式批准。另行验证数学结构和样式，不能因为 EPUBCheck 通过而略过。

### 11.5 真实目录批测

递归扫描 `.docx` 但同时检查容器类型；跳过 `~$` 临时锁文件，默认不跟随符号链接，跳过原因写报告。按输入 hash + engine/filter/profile hash 建缓存，改变任意转换组件就失效。

每文件独立沙箱；先默认并发 1，再通过性能结果配置并发。一个文件失败不取消全批，但最终汇总返回失败状态。保存用户原件测试前后的 hash，不能修改原件以“让测试通过”。

真实文档没有全量人工真值时，报告应分开列出自动检查通过、已知限制、人工未评估，而不是给出“100%保真”结论。

---

## 12. 安全、诊断与报告

### 12.1 安全预算

默认预算必须集中配置并经 M0 实测调整。初始设计值可取：输入上限 100 MiB、解压总量 512 MiB、单 XML 64 MiB、条目数 10000、XML 深度 128、样式继承深度 128、单作业 120 秒。运行时内存上限依实际模块需求冻结，不能只写一个未验证的数字。

预算必须在解包和解析过程中执行，不能先完整展开巨大文件再检查。限制路径穿越、重复 ZIP 条目歧义、外部关系、DTD/外部实体、超长样式链、巨型文本、恶意 CSS 和不安全 SVG。

原生辅助路径也必须配置相同的禁止网络策略，不能因为 WASM 编译禁用 HTTP 就推断所有预检器、Filter 和宿主工具均不会联网。

### 12.2 诊断格式

```json
{
  "code": "DOCX_THEME_UNRESOLVED",
  "severity": "warning",
  "stage": "resolve",
  "sourcePart": "word/document.xml",
  "sourceRef": "r000017",
  "property": "color",
  "action": "used-explicit-fallback",
  "message": "主题引用无法解析，已采用可用的显式颜色回退"
}
```

代码至少覆盖：协议/引擎不匹配、非法属性、缺失父样式、循环继承、缺失主题、基准推断回退、不支持条件样式、不支持 OLE/图形、图片缺失、链接失效、Lua 错误、WASM trap、超时、超内存/解压预算、EPUB 校验失败。

严格模式将无法准确处理的已请求属性升级为失败；宽松模式允许有明确报告的回退。不允许 blanket catch 后返回空字符串并算成功。

### 12.3 退出码建议

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功，允许存在已记录且策略允许的 warning |
| 2 | 参数或配置错误 |
| 3 | 引擎、协议、hash 或运行时不兼容 |
| 4 | 输入格式/损坏/安全预检失败 |
| 5 | Reader / Filter / Writer 转换失败 |
| 6 | 输出/资源/EPUB 验证失败 |
| 7 | 时间、内存等预算超限 |
| 8 | 批量任务存在失败项 |

取消另设可识别状态；保持宿主信号退出约定，避免与正常失败混淆。

### 12.4 报告包

```text
<case-or-source-hash>/
├── input-manifest.json
├── build-manifest.json
├── source.json
├── resolved-styles.json
├── normalized.json
├── styles.css
├── output.html
├── output.epub
├── assets/
├── diagnostics.json
├── assertions.json
├── semantic-diff.json
├── epubcheck.json
└── summary.json
```

本地私有真实语料报告包含内容，必须 gitignore；共享 CI 只使用获授权样本。stdout 默认显示摘要，完整内容只保留在明确指定的本地目录。

汇总状态必须使用 `passed / failed / skipped / not-run / not-evaluated` 等独立值，不能把未运行的测试计入通过率分母后仍宣称全通过。

---

## 13. 里程碑与最终验收

| 里程碑 | 包含任务 | 放行条件 |
| --- | --- | --- |
| M0 本地基线 | DEV-00、DEV-01 | 最终构建路线可运行 Lua、公式与 EPUB；不启动浏览器 |
| M1 源数据完整 | DEV-02、DEV-03 | 协议/开关完成；源值和上下文可追踪；语义不退化 |
| M2 插件策略 | DEV-04 至 DEV-07 | 继承、字体、颜色、字号用例通过；无 Reader 业务逻辑 |
| M3 完整转换 | DEV-08 至 DEV-11 | HTML/EPUB、资源、真实语料批测与安全检查完成 |
| M4 可升级发布 | DEV-12、DEV-13 | 最终 WASM 全测、性能基线、升级演练与回滚齐备 |

发布必须满足：全部 P0 用例实现并通过；没有新增未批准的上游结构差异；同一分发 WASM hash 已跑全门禁；EPUBCheck 无 error；资源引用与数学结构通过；关闭增强与上游语义相符；全部源文件未被修改；没有隐式浏览器测试或原生回退；构建/插件/配置/测试版本齐备。

真实样本未提供时，可以验收合成与作者金样阶段，但不能把 M3 的真实语料子项签成通过。没有实际浏览器/阅读器视觉测试时，对外支持描述限于经验证的转换和格式数据能力。

发布物：最小 patch series、外部 Lua 插件、profiles、Wrapper、本地 Runner、同源 WASM/原生构建脚本、最终产物 hash、fixture/expected/golden、全量测试报告、真实目录批测工具、支持/不支持清单、性能数据、许可证与对应源码材料、升级及回滚文档。

---

## 14. 完成定义与执行纪律

每个 DEV 任务要能从需求编号追溯到代码、测试编号和报告；P1 未实现项公开列出，不用空函数或永远返回 true 的断言冒充完成。

不能自动更新金样解决升级失败；不能通过关闭相关测试缩小支持范围而不记录；不能只验证一个红色单词就声称继承/主题已实现；不能只运行原生 pandoc；不能只检查生成文件是否存在；不能把所有 XML 字段打包进 AST 就宣称全部格式已经正确解释。

公式、脚注、表格等已有能力继续由 Pandoc 处理。补丁失败时先看源采集与包装位置，不回到维护两套正文解析器。

最后交付的能力应当是：**用户在本地运行一条命令，以实际发布的 WASM 转换真实 DOCX，得到可追踪的字体、相对字号、颜色及完整输出资源；调整阅读策略只改插件/profile；跟随上游时只需重放小范围采集补丁并重新跑同一套测试。**

---

## 附录 A：详细测试用例目录

以下用例是待实现的验收目录，不是已执行结果。对应机器可读文件为 `pandoc_style_test_catalog_v2.json`。每条用例均需独立断言、失败诊断和 P0 状态，不能用“整体正常”替代。

本目录共 **140 项 P0 测试**；参数化和属性测试展开后，实际执行项应更多。

### A.CAP 采集、开关与协议（L1）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| CAP-01 | **增强关闭**：相同 DOCX、相同修订/样式选项，分别使用未打补丁上游与补丁引擎，均关闭增强。 | 语义 AST 相同；不存在项目 source Meta/Attr；原有警告不被吞掉 |
| CAP-02 | **直接字体颜色字号**：一个 run 指定 Times New Roman、FF0000、sz=24。 | raw AST 精确保留字体名、RGB 原值和半磅字符串 24；文本不变；没有 em/rem/CSS |
| CAP-03 | **只有继承格式**：run 没有 rPr，只引用含字号、颜色的段落/字符样式。 | 该 run 仍有可解析上下文引用；关联样式声明完整；不错误解释为无格式 |
| CAP-04 | **扩展不加 Filter**：开启 docx_style_data，输出 JSON，不执行 Lua。 | 只包含源属性和上下文；不选择正文基准；不生成业务 CSS |
| CAP-05 | **错误引擎握手**：把未打补丁的官方 WASM 配给请求 preserve 的 Wrapper。 | 请求在能力检查或 Reader 阶段明确失败；无静默降级；报告实际引擎 hash |
| CAP-06 | **单位与双字号**：同一个 run 同时声明 sz=24、szCs=28。 | 两个原值独立存在且单位明确；不互相覆盖；字段缺失不填 0 |
| CAP-07 | **命名空间前缀改变**：将 w、m 前缀替换为不同前缀但保持 namespace URI。 | 源属性及标准结构结果与原样本等价；无硬编码前缀导致漏采集 |
| CAP-08 | **部件关联发现**：使用合法但非典型的主题/样式关系目标路径。 | 按关系找到资源或明确报告上游限制；不得读取同名错误文件；源 part 可追踪 |
| CAP-09 | **不同位置相同文本**：三段均为 Hello，但各自字体/颜色不同。 | 按来源引用关联属性；不能按文本搜索错配；每位置预期正确 |
| CAP-10 | **XML run 拆分**：把一个相同样式 run 拆成多个 run，内容和属性保持不变。 | 删除源注解后的语义一致；内容不重复；等效样式不变 |
| CAP-11 | **现有属性保留**：输入自定义样式、书签、已有语义 Span，再开启 +styles 与采集。 | 不覆盖 custom-style、ID 或原有 Attr；项目使用独立命名空间 |
| CAP-12 | **版本缺失与未知版本**：分别输入无 schema、已支持 schema、新 major schema 的 enriched JSON。 | 按配置报告普通 AST或协议错误；未知 major 不盲目解析；不生成似是而非 CSS |
| CAP-13 | **保留与忽略分界**：正文、表格、脚注、尾注、删除修订内均放置不同样式。 | 按已选择修订策略保留对应来源；不在忽略区提取后错误回填正文 |
| CAP-14 | **源元数据伪装**：DOCX 用户 metadata 中伪造 docx-style-source 字段。 | 内部来源标记不能被用户 metadata 覆盖；冲突诊断明确；增强能力不可伪造 |

### A.ST 样式继承与上下文（L2）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| ST-01 | **文档默认**：只在 docDefaults 中设 11pt、正文字体与色。 | 有效值为对应默认值；provenance 指向 docDefaults；无固定 12pt 假设 |
| ST-02 | **段落样式 rPr**：段落样式规定 14pt，run 无直接字号。 | 有效字号 14pt；来源为段落样式，不是段落标记 |
| ST-03 | **多层 basedOn**：正文样式 A→B→C 分别提供字体、字号、颜色。 | 逐属性取得正确最近声明；三个属性的 provenance 可不同 |
| ST-04 | **字符样式覆盖**：段落红色 12pt，字符样式蓝色但未声明字号。 | 颜色来自字符样式；字号继续为 12pt；不整对象替换导致字号丢失 |
| ST-05 | **直接格式优先**：字符样式 14pt 蓝色，run 直接声明 10pt 红色。 | 有效值 10pt 红色；来源均为直接格式；未声明的字体仍继承 |
| ST-06 | **显式清除**：上层有高亮，下层显式 none。 | 下层结果无高亮；none 不当作 missing；trace 记录清除 |
| ST-07 | **段落标记反例**：pPr/rPr 设 30pt，段落正文有效字号为 12pt。 | 段落文字不无条件变 30pt；源段落标记信息与文字属性分离 |
| ST-08 | **编号符号反例**：编号级别 rPr 设 24pt 红色，条目正文 12pt 黑色。 | 正文不被编号符号样式污染；列表起始编号和层级不变 |
| ST-09 | **linked 不作为 basedOn**：段落/字符 linked 样式提供冲突属性。 | 只按正确 linked 语义解释；不能当普通继承链连接；无循环误判 |
| ST-10 | **缺失父样式**：样式的 basedOn 指向不存在 ID。 | 有稳定诊断；已有直接值仍可使用；严格模式失败/宽松降级符合规则 |
| ST-11 | **循环与深度**：构造 A→B→A 以及超过配置深度的链。 | 有限时间终止；来源链可定位；不栈溢出或无限循环 |
| ST-12 | **常用表格条件**：整表、首行、末行、首列、末列和直接格式冲突，分别参数化。 | 每个单元格文字按已审核规则选值；不靠 HTML nth-child 猜测 |
| ST-13 | **条纹与四角**：行列条纹和角单元格规则，包含 tblLook/cnfStyle 不同组合。 | 开启/关闭及优先级匹配独立预期；不支持组合明确 unresolved |
| ST-14 | **合并和嵌套表格**：横纵合并单元格与嵌套表格使用不同文字条件样式。 | 网格位置和作用域正确；内表不继承外表不应适用的条件 |
| ST-15 | **注释独立上下文**：正文与脚注/尾注有相同 style ID 引用和不同直接格式。 | 作用域、来源 part 和文字有效值正确；不按正文顺序错配 |
| ST-16 | **跨文档缓存隔离**：连续转换 A/B，两个文件的同名样式定义不同。 | B 不复用 A 的有效值；缓存 key 包含文档身份与协议/profile 版本 |

### A.FONT 字体与文字完整性（L3）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| FONT-01 | **ASCII 与中文混排**：同一 run 写 Hello中文，ascii=Times New Roman、eastAsia=楷体。 | 字体槽位与分段规则正确；原字符序列完整；不能仅检查有两个字体名 |
| FONT-02 | **hAnsi 与扩展字符**：拉丁扩展、希腊字符及常用符号配不同槽位。 | 已声明支持的字符路由匹配预期；不支持细节有声明；不丢符号 |
| FONT-03 | **cs 与语言提示**：阿拉伯文字及强制 cs/hint 参数化样本。 | 源 hint/lang/cs 不丢；选择规则符合覆盖范围；不拆坏文本 |
| FONT-04 | **主题字体 major/minor**：主题字体与直接字体属性同时存在，包含中文主题语言。 | 按核实的 OOXML 优先级解析；不采用显式属性永远优先的简化 |
| FONT-05 | **主题字体缺失**：主题 token 无目标字体或主题部件缺失。 | 保留未解析源引用；使用有记录的回退；不伪造原字体已保留 |
| FONT-06 | **reader 字体模式**：同一文件运行 source 和 reader 两种模式。 | source 保留受控原字体；reader 不强制原字体；内容及字号不变 |
| FONT-07 | **字素完整**：包含组合重音、emoji ZWJ、变体选择符和 CJK 扩展字符。 | 字体分段不拆字素或丢代理对；代码点序列与源相同 |
| FONT-08 | **连续脚本文字**：复杂文字连写与中西文切换位置测试。 | 连续文字尽量保持同段；不逐字符生成破坏整形的结构；能力限制明确 |
| FONT-09 | **字体名转义**：字体名包含引号、反斜杠、分号及 CSS 注入片段。 | CSS parser 只看到预期 font-family 声明；无新增规则、url 或事件内容 |
| FONT-10 | **字体文件缺失**：声明本机不存在的字体，不提供字体文件。 | 输出合法回退链；报告仅保留名称；不宣称实际渲染字体已验证 |
| FONT-11 | **字体嵌入禁用**：DOCX 包含嵌入字体关系和数据。 | 默认不分发字体；报告策略；无未授权 @font-face 或字体拷贝 |
| FONT-12 | **样式合并边界**：相邻同字体但不同链接/书签/注释范围。 | 去重不合并语义边界；ID、链接目标、文本顺序不变 |

### A.SIZE 字号与相对缩放（L3）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| SIZE-01 | **半磅换算**：sz=21，指定正文基准 12pt。 | 有效字号 10.5pt；ratio=0.875；原值保持 21 |
| SIZE-02 | **用户示例 1.2 倍**：sz=24，指定正文基准 10pt。 | 有效字号 12pt；ratio=1.2；只在 Filter 生成相对值 |
| SIZE-03 | **18pt 标题**：18pt 标题，基准 12pt，root-rem。 | Header 语义保留；ratio=1.5；CSS=1.5rem |
| SIZE-04 | **同字号嵌套**：正文12pt、标题18pt、标题内run仍18pt，container-em。 | 标题1.5倍，内部相对父级1倍；最终不是2.25倍 |
| SIZE-05 | **嵌套缩小**：18pt 标题内部12pt片段，container-em。 | 内部为2/3em（允许序列化误差）；相对正文最终1倍 |
| SIZE-06 | **根字号四档**：12/16/20/24px 根字号，比例1.5与0.875。 | 数值模型得到规定四组值；误差≤0.0001 ratio；报告不称浏览器渲染 |
| SIZE-07 | **rem 与 body 分离**：root-rem 输出，模型只改变 body 而不改变 html。 | 测试明确证明 rem 不随 body 变化；Wrapper/profile 不错误选择缩放入口 |
| SIZE-08 | **自动基准抗封面**：正文12pt，封面48pt，标题18pt。 | auto选择正文候选12pt；封面/标题不主导；输出置信度和候选统计 |
| SIZE-09 | **run 拆分不变性**：同段12pt正文拆成1、10、100个run。 | auto基准和有效样式不变；统计按字符而不是run个数 |
| SIZE-10 | **候选不足回退**：只有公式/图片或没有可判定字号的文档。 | 使用配置明确的fallback并告警；不把估计值写成源属性 |
| SIZE-11 | **非法字号**：0、负数、非数字、超预算值、缺失值分别输入。 | 分清缺失与非法；无NaN/Infinity CSS；严格/宽松按策略处理 |
| SIZE-12 | **不同脚本字号**：sz=24、szCs=28的混排run。 | 相关脚本选用12pt/14pt；不把szCs当全段字号；来源正确 |
| SIZE-13 | **上下标避免双缩**：正文上标/下标与显式小字号组合。 | 保留Superscript/Subscript；样式包裹不重复缩小；输出规则模型符合金样 |
| SIZE-14 | **表格与标题基础CSS**：表格内标题、小字注释和外层不同字号。 | 项目基础CSS与生成层级协调；未遗漏UA/默认模板字号影响的受控项 |
| SIZE-15 | **关闭与绝对模式**：同一输入运行 relative、absolute、off。 | 相对模式无未经允许的pt/px；absolute明确标识；off不生成字号覆盖 |
| SIZE-16 | **插件幂等**：相同profile对已规范化AST再运行一次插件。 | 没有重复样式/Span；字号不再乘比例；稳定CSS hash |

### A.COLOR 颜色、主题与背景（L2-L3）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| COLOR-01 | **直接 RGB**：FF0000、00FF00、0000FF及大小写变体。 | source原值可追踪；effective规范为等效RGB；source模式不任意调整 |
| COLOR-02 | **继承前景色**：默认/段落/字符/直接颜色逐层冲突。 | 逐属性按优先级得到独立预期；provenance指出最终来源 |
| COLOR-03 | **themeColor 与 val**：主题引用和直接 val 同时存在。 | 按规范优先级解析；保留两种源信息；不盲目只读val |
| COLOR-04 | **主题 tint**：选用独立审核的已知色板与 tint 参数。 | effective RGB精确匹配独立金样；不能用生产算法生成expected |
| COLOR-05 | **主题 shade**：已知主题色与 shade 参数。 | effective RGB匹配金样；边界值及舍入固定 |
| COLOR-06 | **主题映射与系统色**：颜色映射、sysClr/lastClr 等受控样本。 | 映射解析或明确限制；不会选错色板槽；缺失有诊断 |
| COLOR-07 | **缺失主题回退**：themeColor存在但主题部件损坏/缺失，同时有或无val。 | 分别走记录过的显式回退或unresolved；不静默设黑 |
| COLOR-08 | **auto 覆盖红色**：父级红色，子级显式auto。 | auto不是missing；按reader正文前景色策略处理；不直接inherit父级红色 |
| COLOR-09 | **未声明颜色**：整个run不声明颜色，只有正常继承来源。 | 继续按有效作用域继承；不擅自生成auto或固定黑色 |
| COLOR-10 | **高亮与none**：父层yellow高亮，子层none与缺失分别测试。 | none清除，缺失继承；不能混同 |
| COLOR-11 | **纯色底纹**：run底纹有fill，另有themeFill及显式清除的参数化样本。 | 保留源声明；输出已支持纯色；显式清除不重新继承 |
| COLOR-12 | **高亮底纹叠加**：同一片段同时存在高亮和底纹。 | 按明确层叠规则输出；source分别保留；不能只留一个无来源background |
| COLOR-13 | **reader配色策略**：同一文件输出source和reader颜色模式，含图片。 | 源数据不变；reader模式按配置；图片不被invert/filter反色 |
| COLOR-14 | **非法颜色/不支持图案**：恶意CSS色值、非法hex、复杂底纹图案。 | 不注入CSS；支持外特征有unresolved/unsupported；严格模式不算成功 |

### A.REG 上游文档语义回归（L4）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| REG-01 | **标题与段落**：Heading1/2、正文及自定义段落样式并带源字体。 | 标题级别和文本顺序与同选项上游一致；不降级成普通Div |
| REG-02 | **复杂列表编号**：起始3、续号、重启、嵌套与罗马数字样本。 | 新增样式不改变上游列表语义/起始/层级；已知上游限制单独记录 |
| REG-03 | **脚注与尾注**：正文多个引用，注释内含样式、链接和公式。 | Note内容、引用顺序、目标关系不变；注释样式有正确来源 |
| REG-04 | **行内公式**：句中分数前后有空格、标点和字体Span。 | Math仍为行内；分子分母正确；前后文本/空白不丢 |
| REG-05 | **独立公式**：独立OMML含根式与上下标。 | Math显示类型不变；没有重复登记oMathPara内部oMath；结构匹配金样 |
| REG-06 | **矩阵与积分**：受控矩阵、积分、求和、带括号复杂公式。 | MathML矩阵行列及运算结构正确；不能只检查存在math标签 |
| REG-07 | **数学内部样式边界**：公式外围正文带字体/颜色/字号。 | 不对MathML所有后代强制正文CSS；未支持公式内部源着色有准确能力说明 |
| REG-08 | **旧 OLE/MTEF**：含旧式公式对象及可用或缺失预览图。 | 不伪装成OMML成功；记录对象来源与降级/警告；不自动OCR |
| REG-09 | **合并表格**：rowspan/colspan、表头、嵌套段落。 | 单元格合并和文本结构与上游一致；样式包装不打乱表格 |
| REG-10 | **图片与题注**：图片前后题注、alt文字、嵌入图片、重复图片。 | 图片/题注结构不退化；资源可用；去重不丢任何显示位置 |
| REG-11 | **超链接书签**：内部外部链接、书签跨段、同文字不同目标。 | href、ID及范围保持；字体切分不改变目标 |
| REG-12 | **修订三模式**：同一文档分别accept/reject/all，含带颜色的插入与删除。 | 与相同模式上游一致；不丢all模式标记或把删除文本误计成正文 |
| REG-13 | **引文与域**：已有上游可识别的引文字段、REF与普通可见文字。 | 原有Cite/Link/可见文字语义不退化；不新增未验证的引用解析承诺 |
| REG-14 | **粗斜体等语义**：粗体、斜体、删除线、下划线、代码和上下标。 | 不重写上游toggle行为；去源注解后相关节点保持 |
| REG-15 | **图表与特殊容器**：图表/SmartArt/文本框/页眉页脚包含重要内容。 | 依据上游能力盘点已保留与未输出内容；未支持对象不能无报告消失 |
| REG-16 | **可重复来源映射**：同一文件同一引擎/profile重复导入三次。 | 来源与样式ID稳定；不承诺跨任意上游版本永久稳定；内容hash一致 |

### A.OUT HTML、EPUB 与资源（L5）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| OUT-01 | **媒体跨JSON边界**：DOCX→source JSON后关闭进程，再用新实例输出。 | 媒体通过显式bundle恢复；图片不依赖旧实例内存；故意缺失媒体时明确失败 |
| OUT-02 | **CSS引用完整**：多个样式类、多章节EPUB和外置HTML资源。 | 所有类有对应声明；各章正确关联CSS；无孤立生成样式 |
| OUT-03 | **MathML输出**：多种行内/独立公式输出HTML和EPUB。 | MathML命名空间与结构正确；可用TeX注释与表达一致；不是静默图片替代 |
| OUT-04 | **EPUB资源属性**：某章节含MathML，另一个无MathML。 | OPF相关资源属性符合实际内容；EPUBCheck无对应错误 |
| OUT-05 | **EPUB结构**：包含目录、标题、语言、多章、图片与注释。 | mimetype/container/manifest/spine/nav合规；EPUBCheck零error；warning分类 |
| OUT-06 | **跨章内部链接**：引用目标在不同章节，含脚注与书签。 | href相对路径与fragment均有目标；不能只检查ID数量 |
| OUT-07 | **非法持久化路径**：资源阶段使用临时目录和blob URL的负面输入。 | 最终EPUB无宿主绝对路径、file/blob引用；负面样本明确被拒绝或修复 |
| OUT-08 | **调试数据不泄漏**：source metadata包含内部路径、完整样式graph。 | 生产HTML/EPUB不泄漏调试数据；允许ID/类保留；报告仍可追踪 |
| OUT-09 | **二进制输出**：EPUB命令产生普通日志、警告和二进制。 | 日志进入独立通道；EPUB ZIP无日志污染；哈希和校验通过 |
| OUT-10 | **原子写入**：模拟Writer失败、磁盘满与输出目录不可写。 | 不覆盖有效旧输出；不留下成功命名的半文件；退出码正确 |
| OUT-11 | **同源双输出**：同一source bundle同时派生HTML/EPUB。 | 相同profile下文字/数学/有效样式等价；DOCX只读取一次；资源manifest一致 |
| OUT-12 | **重复导出可比较**：相同输入与配置重复生成EPUB。 | 解包语义与CSS稳定；时间戳/ZIP差异合理归类；不以ZIP不等误报语义回归 |

### A.WASM 本地运行时与生命周期（L0-L5）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| WASM-01 | **最终产物hash**：用发布目录WASM执行全部测试并生成分发包。 | 测试与解压后的分发WASM SHA-256完全相同；不存在测试专用替代构建 |
| WASM-02 | **imports与功能探针**：检查命令入口、WASI imports和所需异常处理特征。 | 不支持时启动前给出可操作错误；不只使用--version作为兼容判据 |
| WASM-03 | **Lua真实执行**：Filter读取Meta、遍历Span、输出CSS并写诊断。 | 证明内嵌Lua执行；非仅传入脚本参数；JSON/CSS结果正确 |
| WASM-04 | **Lua错误路径**：触发pcall与未捕获异常，含库加载失败。 | 错误不导致运行时挂起；退出码/日志可定位；下一作业正常 |
| WASM-05 | **插件相对依赖**：从不同cwd启动同一插件入口。 | require依赖按插件目录解析；不读取当前目录同名恶意文件 |
| WASM-06 | **中文空格路径**：文件与输出目录含中文、空格、emoji。 | 参数按数组传递；输入/输出一致；不发生shell展开 |
| WASM-07 | **参数顺序**：运行时挂载参数与Pandoc参数分别记录。 | Wasmtime参数在WASM之前；程序参数在之后；--dir不会误交Pandoc |
| WASM-08 | **隔离与新实例**：连续运行A/B，每阶段新命令实例，可缓存编译模块。 | 无上一次MediaBag/Meta/CSS残留；不重复调用已终止实例_start |
| WASM-09 | **优化前后等价**：同源码构建debug及最终optimized WASM。 | 语义与插件行为一致；正式报告仍使用最终optimized hash |
| WASM-10 | **原生WASM对照**：同一source/profile分别原生和WASM转换。 | canonical AST/样式/资源语义等价；差异有解释；原生不能代替WASM门禁 |
| WASM-11 | **无HTTP与进程依赖**：关闭网络，Filter/预检遇到外部资源或系统调用请求。 | 主流程可离线完成；不隐式调用外部转换器；受限操作有诊断 |
| WASM-12 | **超时取消**：注入超时任务并随后提交正常文档。 | 任务被终止、目录回收、结果状态明确；正常文档仍可转换 |
| WASM-13 | **没有浏览器依赖**：在未安装浏览器的本地/CI执行all套件。 | 没有启动无头浏览器或要求安装Playwright；视觉项标not-evaluated |
| WASM-14 | **本地跨平台冒烟**：在声明支持的本机平台运行同WASM+各自运行时。 | 路径、退出码、Lua与EPUB最小闭环通过；原生可执行文件按平台独立构建 |

### A.SEC 安全、隐私与批量恢复（L6-L7）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| SEC-01 | **ZIP路径穿越**：ZIP条目含../、绝对路径、重复歧义条目。 | 解包前或过程中拒绝；暂存目录外文件不变；无覆盖输入 |
| SEC-02 | **解压预算**：压缩炸弹、超条目数、超单文件大小。 | 流式预算生效；未先完整展开；错误代码为预算/无效输入 |
| SEC-03 | **XML实体与深度**：含DTD/外部实体、深层XML和超长属性。 | 无外部读取/网络；受控终止；不崩溃宿主 |
| SEC-04 | **外部关系与SVG**：外部图片关系、不安全SVG或脚本类链接。 | 按安全策略拒绝/净化并记录；不发网络请求；不激活脚本 |
| SEC-05 | **命令与CSS注入**：恶意文件名、字体名、profile值和未授权Filter路径。 | 无shell/CSS/动态插件注入；Wrapper仅接受已授权路径及白名单选项 |
| SEC-06 | **损坏与加密输入**：伪docx、二进制doc、加密OOXML、截断ZIP。 | 识别类型/失败阶段明确；不作为普通文本成功输出 |
| SEC-07 | **源文件只读**：对真实语料转换前后计算hash和必要时间/权限信息。 | 源内容hash不变；不就地修复或保存；输出不覆盖输入 |
| SEC-08 | **目录扫描**：语料含~$锁文件、符号链接、不可读文件、重复内容。 | 每个跳过/去重有记录；默认不追踪符号链接；目录不存在非成功 |
| SEC-09 | **失败恢复与缓存**：批次中间损坏文件；修正profile后resume。 | 坏文件不阻止其余；批次失败状态保留；cache包含WASM/filter/profile hash |
| SEC-10 | **私有数据不上云**：真实语料报告生成并检查网络/版本控制范围。 | 无自动上传；私有目录gitignore；stdout默认摘要；未跑真实文件标not-run |

### A.PERF 性能、体积与预算（L7）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| PERF-01 | **冷启动和热执行**：同机记录运行时首次编译与缓存后的转换。 | 分别统计编译/实例化/解析/过滤/写入；不混合为一个不可解释平均值 |
| PERF-02 | **大量run**：长文本拆成数万run，包含重复和少量变化样式。 | 耗时/AST体积可测；无明显逐run重复样式全文；语义不变 |
| PERF-03 | **复杂样式图**：大量共享basedOn和条件样式，包含合法深链。 | Resolver缓存有效；无指数展开；有效值正确；深度预算生效 |
| PERF-04 | **图片密集**：大图片和重复图片，接近但不超过已冻结预算。 | 峰值内存与媒体体积记录；完整图片输出；不是靠删图达标 |
| PERF-05 | **连续批处理**：顺序执行至少100份小文档。 | 完成后无持续增长的未释放job/进程；跨文档数据隔离；峰值有报告 |
| PERF-06 | **同机回归阈值**：S/M/L基准在锁定机器多次运行，与已审批基线比较。 | 中位耗时/峰值内存阈值执行；噪声策略透明；不拿原生数值比较WASM |
| PERF-07 | **体积与去重**：相同样式重复次数增加10倍。 | CSS类数量随独特样式而非run数量增长；source/normalized体积单列 |
| PERF-08 | **预算失败后恢复**：超过单作业预算后立即运行正常样本。 | 超限有明确原因、无半成品；下一作业成功；禁止整个批测永久挂起 |

### A.UP 升级、补丁与发布治理（L7）

| ID | 场景与输入/操作 | 必须断言 |
| --- | --- | --- |
| UP-01 | **干净重放**：在锁定上游新工作树按series重放补丁。 | 无手工隐含改动；补丁顺序记录；产物来源完整 |
| UP-02 | **重复应用拒绝**：对已应用补丁的树再次执行升级脚本。 | 明确失败且不破坏已有树；不采用rebase后再重复apply |
| UP-03 | **补丁范围预算**：CI审计本次修改路径及业务字符串。 | 只在批准边界修改；Reader无CSS/基准策略；例外必须有ADR |
| UP-04 | **四象限差异**：比较旧上游/旧补丁、新上游/新补丁。 | 上游变化与项目回归分开；链接/公式/编号等关键差异不可静默豁免 |
| UP-05 | **只改插件不重编**：修改字体映射或相对字号profile后重新导出。 | WASM hash不变；输出按新规则变化；源raw AST仍相同；测试覆盖新增策略 |
| UP-06 | **协议兼容与回滚**：新旧plugin/schema组合与旧发布包回滚。 | 不兼容组合阻止运行；完整旧bundle可恢复；不能只回滚WASM留下新插件 |
| UP-07 | **金样审查**：制造源色或公式结构变化再运行golden测试。 | 默认测试失败；更新金样需可审查diff与批准；无自动全量覆盖 |
| UP-08 | **发布完整性**：检查最终包、源码/许可/版本清单和全套报告。 | hash及协议相符；已发布平台有冒烟证据；所有P0有passed或明确阻断，未测试不冒充通过 |

---

## 附录 B：任务—测试追踪表

| 开发任务 | 主要验收用例 |
| --- | --- |
| DEV-00 版本与基线 | UP-01、UP-08、WASM-01、WASM-02 |
| DEV-01 本地 WASM | WASM-02 至 WASM-08、WASM-11、WASM-13 |
| DEV-02 协议与开关 | CAP-01、CAP-03 至 CAP-06、CAP-11、CAP-12、CAP-14 |
| DEV-03 源属性采集 | CAP 全部、REG 全部的 raw/strip 阶段 |
| DEV-04 Resolver | ST 全部、COLOR-02 至 COLOR-09 |
| DEV-05 字体颜色 | FONT 全部、COLOR 全部、SEC-05 |
| DEV-06 相对字号 | SIZE 全部、PERF-02、PERF-07 |
| DEV-07 Wrapper | CAP-05、CAP-14、SIZE-15、WASM-05 至 WASM-07、SEC-05 |
| DEV-08 输出资源 | OUT 全部、REG-04 至 REG-11 |
| DEV-09 安全盘点 | SEC-01 至 SEC-07、REG-08、REG-15 |
| DEV-10 测试框架 | 全目录都有执行/断言/证据；UP-07 |
| DEV-11 真实语料 | SEC-07 至 SEC-10、OUT 全部的 corpus 实例 |
| DEV-12 性能兼容 | PERF 全部、WASM-09 至 WASM-14 |
| DEV-13 升级发布 | UP 全部、CAP-01、WASM-01、WASM-10 |

不要求一份 DOCX 对应一个测试 ID；允许共享 fixture，但每条独立断言必须能单独显示失败。参数化条件应在报告中展开，例如 `ST-12[first-row]`、`ST-12[last-column]`。

## 附录 C：建议 Profile 协议

以下 YAML 是配置设计示例，需要实现 schema 与参数映射后才能使用：

```yaml
schema: pandoc-plus-profile/1
name: academic
capture:
  enabled: true
style:
  font: source
  color: source
  size:
    enabled: true
    mode: relative
    scaleProfile: root-rem
    base: auto
    fallbackPt: 12
  theme: resolve
  highlight: preserve
  shading: solid-only
output:
  family: html-epub
  math: mathml
  css: classes
  retainSourceDebugData: false
conversion:
  revisionMode: accept
  strict: false
security:
  network: deny
  embedFonts: false
  sourceReadOnly: true
```

`epub` profile 应根据受支持宿主的字号入口选择 `container-em` 或 `root-rem`，并配置匹配的基础 CSS；不能仅因文件后缀为 epub 就假定任何阅读器都支持同一缩放机制。

未经实际渲染验证时，配置说明只声明输出的字号约定，不能宣称适配所有 EPUB 阅读器。Reader 字号/颜色切换属于宿主应用的显示状态，不需要重新解析 DOCX。

## 附录 D：测试报告汇总字段

```json
{
  "reportSchema": "pandoc-plus-test-report/1",
  "status": "not-run",
  "engine": {
    "kind": "wasm",
    "sha256": null,
    "runtime": null,
    "runtimeVersion": null
  },
  "pipeline": {
    "upstreamCommit": null,
    "patchSeriesHash": null,
    "sourceSchema": "1.0",
    "filterHash": null,
    "profileHash": null
  },
  "summary": {
    "planned": 140,
    "passed": 0,
    "failed": 0,
    "skipped": 0,
    "notRun": 140
  },
  "corpus": {
    "status": "not-run",
    "sourceFilesModified": null
  },
  "visualRendering": {
    "status": "not-evaluated",
    "reason": "This test plan does not run a browser or reading-system renderer."
  }
}
```

该 JSON 是尚未执行的合法示例，不是本次已跑测试的结果。运行后的报告中 hash、版本、样本及退出码必须是真实值，缺失任何关键证据不能将整体状态设为 passed。

## 附录 E：技术依据

以下资料用于确认当前能力与规范事实；本文的目录、接口、算法边界、测试数量和验收阈值是项目设计要求。引用检索日期为 2026-09-07，Pandoc 源码引用固定在 3.11 tag。实施时将对应完整 commit 与依赖版本写入 lock。

- **[S01] Pandoc 3.11 发布记录。** 基线版本及数学输出参数变更。<https://github.com/jgm/pandoc/releases/tag/3.11>
- **[S02] Pandoc 3.11 DOCX 样式源码。** 当前 RunStyle 与源属性解析范围。<https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx/Parse/Styles.hs>
- **[S03] Pandoc 自定义 Reader 文档。** ByteStringReader 能处理二进制输入；不采用它重写 DOCX 正文是本项目的架构选择。<https://pandoc.org/custom-readers.html>
- **[S04] Pandoc 3.11 Makefile。** `pandoc.wasm`、OPTIMIZE_WASM 和实际构建动作。<https://raw.githubusercontent.com/jgm/pandoc/3.11/Makefile>
- **[S05] Pandoc 3.11 cabal.project。** WASM 条件配置、Lua、禁用 HTTP、交叉编译依赖。<https://raw.githubusercontent.com/jgm/pandoc/3.11/cabal.project>
- **[S06] Pandoc issue #11787。** WASM 与 Wasmtime 的异常处理编码兼容性记录；不作为所有运行时版本的永久结论。<https://github.com/jgm/pandoc/issues/11787>
- **[S07] Microsoft Open XML FontSize。** `w:sz` 的半磅单位。<https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.fontsize?view=openxml-3.0.1>
- **[S08] Microsoft Open XML RunFonts。** 一个 run 的多个字体类别与主题属性。<https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.runfonts?view=openxml-3.0.1>
- **[S09] Pandoc Lua Filters 文档。** 内嵌 Lua、AST 操作与脚本能力。<https://pandoc.org/lua-filters.html>
- **[S10] Microsoft Open XML RunProperties。** 文字属性及样式层级。<https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.runproperties?view=openxml-3.0.1>
- **[S11] Microsoft Open XML ParagraphMarkRunProperties。** 段落标记格式的作用域。<https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.paragraphmarkrunproperties?view=openxml-3.0.1>
- **[S12] W3C CSS Values and Units。** 字体相对长度 em/rem。<https://www.w3.org/TR/css-values-4/#font-relative-lengths>
- **[S13] Microsoft Open XML Color。** 颜色、主题、tint/shade 等属性。<https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.color?view=openxml-3.0.1>
- **[S14] Pandoc 用户手册。** Reader/Writer、JSON、媒体提取、资源与 EPUB 输出选项。<https://pandoc.org/MANUAL.html>
- **[S15] Wasmtime CLI Options。** WASI 命令模块、目录开放与命令行参数顺序。<https://docs.wasmtime.dev/cli-options.html>
- **[S16] W3C EPUBCheck。** EPUB 合规验证工具。<https://www.w3.org/publishing/epubcheck/>
- **[S17] Pandoc 3.11 Extensions。** 格式扩展注册及 Reader 配置路径，供新扩展接线参考。<https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Extensions.hs>
- **[S18] Pandoc 3.11 DOCX Reader。** 标准结构转换、公式路径及新包装的回归审查位置。<https://raw.githubusercontent.com/jgm/pandoc/3.11/src/Text/Pandoc/Readers/Docx.hs>

对应实现如依赖具体 OOXML 色彩变换、主题映射或条件格式优先级，应再在实现文档中列出准确条款及独立预期；不能仅凭本附录的一般性类文档猜出边界规则。
