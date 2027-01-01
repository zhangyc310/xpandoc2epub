# MTEF 独立解码与公式版式复核

[审计目录](../../README.md) · [第一轮](../README.md) · [37 式三方记录](public.csv) · [51 项显示差异](display.csv) · [前测 105 项](before.csv) · [复测 141 项](after.csv) · [Chrome 节点和坐标](views.json)

## 结论与口径

同一批原稿用 docx-js 04e3c5c 和 Go + wazero bc9330b 生成 EPUB。复测 15 份 DOCX、30 本 EPUB，EPUBCheck 5.3.0 零消息。[前测索引](before.json)和[复测索引](after.json)含输入、输出、Go 单文件、检查器及 WASM 的 SHA-256。WASM 为 `73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351`，CGO_ENABLED=0。未替换内核或发布网站。

| 每端分类 | 项数 | 核验依据 |
|---|---:|---|
| 原生 OMML | 47 | 原有 39 项加 8 个新探针，分式样式、运算槽、前后脚本及位置 |
| 公开 MathType | 37 | 11 个 v3、26 个 v5 直接读二进制，全部与两端有序树一致 |
| 其他结构化旧公式 | 41 | 受控生成配方 |
| 仅预览 | 9 | 原有 SVG 可解析与样本文字检查 |
| 明示失败 | 7 | 非法输入的失败提示 |

141 项符合各自预期。每端结构化 125 项，其余 16 项只通过降级策略检查。未发现本组公式遗漏、重复或可定位的错位。前测仅覆盖 5 份输入，其中 4 个分式位置两端失败，另 6 个前置上下标位置 Go 失败。复测另含其他原有公式书，不能把两批总数直接相减。

## 独立解码与语义比对

1. [读取器](../../oracle/mtef.py)仅用 olefile 读取 OLE 容器的 Equation Native 流。按头长度、声明尺寸、尾部填充、版本和记录边界解码，解析行、字符、装饰、模板、堆叠和矩阵。跳过字体、偏移、颜色、尺寸等非运算信息。参照 [MTEF 5 格式](https://rtf2latex2e.sourceforge.net/MTEF5.html)及[样本溯源](../../../../sites-docx/tests/fixtures/legacy-math/public-provenance.json)，每个公开对象对照 SHA-256 与版本。第 30 式的 CW_LOOP 表示顺时针闭合积分 ∲，初版检查器误用 ∱，已更正。
2. [审计器](../../oracle/math_audit.py)由 Word 关系选择真实对象，按主文档、脚注及尾注分组，核对引用数、顺序、表格及前文锚点。两端按 spine 提取 MathML，各自与源树比对。保留分子分母、矩阵空格、箭头上下标、根指数、前置脚本、运算符和积分方向。允许已知双箭头的表格表示和 sin、ln 的隐式应用符。CSV 表达式供人阅读，实际比较嵌套元组。[负例](../../oracle/test_mtef.py)验证两端同时交换分子分母也会报错。
3. 仅支持此批实际用到的记录与变体，未实现所有 MathType 字体、私用符号、模板与手工间距。普通字符括号不做代数解析，不能由此证明任意表达式的运算优先级、可访问性或视觉等价。相同无锚点对象互换仍有盲区。

## 51 项显示差异

[逐项记录](display.csv)包含原文件、段落、正文或注释、对象路径、内部标志及两端 display。structures 22 项，extensions 15 项，public-samples 14 项。全部所在段落无伴随 w:t 正文，JS 为 inline，Go 为 block，包含两个脚注。27 个 v5 声明 inline，22 个 v3 无该标志，2 个 WMF 以载体分类。公开样本中第 1–11 式为 v3，第 14、31、36 式明确 inline。独占段落仍有段落边界，保留两端策略，避免强制改变公式内部样式。51 项差异仍在，居中、行高、大运算符大小及长公式溢出未逐项视觉验收。

## 修复与验证

- docx-js 04e3c5c、Go bcc9f25。原 mfrac bevelled 在 Chrome 仍上下堆叠。lin 使用同基线斜线，skw 使用分数斜线与 mpadded 上下偏移，保留两侧操作数和 TeX 注释。替代表示不再有原生 mfrac 角色，读屏需另测。JS 对旧 C13 快照只认可两个原值对应的精确新结构。Go 仅恢复独立、原子分子分母且与原稿匹配的情况。
- Go bc9330b。Complex 第 3–8 式覆盖带后置上下标的底数、复合下标、嵌套下标、单侧缺省及两组前置上下标。逐槽校验后用 mmultiscripts、mprescripts 和 none 恢复，最后一式把错误承接第二组上下标的加号移回两项之间。非匹配结构不改写。仍跳过自定义 Lua、注体和旧对象，未覆盖任意嵌套前置脚本。
- [Chrome 工具](../../oracle/math-layout.cjs)在 390 × 540、禁用脚本和网络下检查两端同一输入。C13 第 5、6 式修复前数字上边缘相差约 18.66、18.69 px，修复后分别约 0.09、7.94 px。检查斜线左右顺序和数字间距，抽测公式符号未越出视口。未进行全部阅读器、字号和交互测试。

| 样本 | JS 前后 | Go 前后 |
|---|---|---|
| C13 | [前](before-C13-公式-js.png) / [后](after-C13-公式-js.png) | [前](before-C13-公式-go.png) / [后](after-C13-公式-go.png) |
| Complex | [前](before-Complex-js.png) / [后](after-Complex-js.png) | [前](before-Complex-go.png) / [后](after-Complex-go.png) |

Python 30 项、Go 单元测试、JS 数学 18 项、写出 42 项、SDK 30 项通过。网站 SDK 0b7857a，同步后通过类型检查、测试与构建。原 133 项门禁以新公式产物复验，其他书复用历史产物，未全量重转 264 本。[全文锁](reviewed.csv)仅两本 C13 改变。[532 段](current.csv)中 177、178、191、192 新增可见斜线，随后 14 项仅坐标平移。复用原表格测量。分页和页眉页脚声明继续排除。

## 复现

在 xpandoc 根目录使用已构建的两端 CLI、Java 和固定版本 EPUBCheck。为 Python 审计虚拟环境安装 `olefile==0.47`，该依赖不进入转换程序。运行 `python3 -B -m unittest discover docs/epub-audit/oracle` 和 `bash docs/epub-audit/oracle/math-focused.sh "$OUT"`，OUT 为不存在的新目录。前后截图需把两套对应 EPUB 分别解包到输入目录的 before-Complex-js、after-C13-公式-go 等子目录，名称同截图去掉扩展名，执行 `node docs/epub-audit/oracle/math-layout.cjs "$INPUT" "$SCREEN_DIR"`，预先建立截图目录并安装 Chrome 和 Playwright。
