# 旧 Word 二进制公式：基础支持与缺口补齐

2026-09-09。范围为 xpandoc 内核、CLI 和 `web-demo/`；不包含 `docx-www/`、`sites-docx/`、mindmap 接入、旧 `.doc`、公式编辑或 DOCX 回写。本次没有 Git 提交、推送或线上发布。

## 用法

本轮验证使用 Node 24.3.0、锁定的 Wasmtime 48.0.1，以及 `dist/pandoc.wasm`。首次安装运行依赖：

```sh
npm ci
node packages/cli/pandoc-plus.mjs input.docx -o result.html --report=report
node packages/cli/pandoc-plus.mjs input.docx -o result.epub --report=report-epub
node packages/cli/pandoc-plus.mjs input.docx -o result.json --report=report-json
# 样式保留和公式转换可同时使用
node packages/cli/pandoc-plus.mjs input.docx -o styled.html --preserve-font --preserve-color --preserve-font-size
# 任一公式/图片降级即退出 5，不替换已有输出；保留诊断附件
node packages/cli/pandoc-plus.mjs input.docx -o strict.epub --strict --report=strict-report
```

公式转换默认开启。不开 `--preserve-*` 时跳过样式过滤，仍处理公式资源。转换期间只使用已安装的本地资源，不加载远程字体、脚本或渲染服务。

`node web-demo/server.mjs` 默认监听 [本机 8765](http://127.0.0.1:8765/)。可通过 `PORT` 选择未占用端口，本次验收使用 8766。选择 DOCX 后可预览 HTML、下载 EPUB 或查看 JSON。新公式直接使用浏览器 MathML；已有 OMML 公式沿用原路径。预览图片会先内嵌为 data URL，临时目录删除后仍可显示。

## 支持范围

| 内容 | v3 / v5 的本期行为 |
| --- | --- |
| OLE 容器 | 按 DOCX 关系读取 CFB 中 `Equation Native`，支持普通 FAT 和 MiniFAT；不激活 OLE |
| WMF 内嵌公式 | 按 META_ESCAPE/MFCOMMENT 的 MathType/0x5555 或 AppsMFCC v1 分块协议提取；不扫描任意字节猜测公式 |
| 分式 | 普通/行内分式，已知斜线变体 |
| 上下标 | 前置/后置上下标、左右组合、多组前置标、合法空底数；连续数字先合并，`12²` 与前置标的 `12` 底数保持完整 |
| 根号 | 平方根、带指数根号 |
| 运算符 | 求和、乘积、并交、大积分及其上下限、常见函数 |
| 矩阵/多行 | 普通矩阵、内部分隔线及四侧独立外框（实线/虚线/点线）、Pile 多行结构 |
| 括号 | 已知伸缩括号、方括号、花括号、绝对值、上下取整等模板 |
| 箭头 | 单箭头、相向双箭头/鱼叉箭头，等长及上长下短/上短下长，保留上下标签 |
| 修饰 | 点、横线、帽、波浪线、向量、撇/左反撇、横向/斜向删除线等已知 embellishment |
| 旧空格 | 按 fnSPACE 字体解释 EBxx 间距，包括沿用该编码的 v5 样例，不误转箭头 |
| 位置与引用 | 行内/独立、正文/表格/脚注、文字混排、同一对象重复引用 |
| OMML | 保留原 Pandoc `Math` 路径并回归 |

数学内容与常见布局优先。显式尺寸、手动微调和公式颜色会规范化，并写入 `data-math-notes`；不保证旧 MathType 的字体度量、间距和每一种视觉变体。

无法可靠映射时，整条公式降级，避免输出缺项 MathML。当前公开语料 37 个样本均可结构转换，原先拒绝的 9 个已补齐，逐项结果见 [public-samples.json](../tests/results/legacy-math/public-samples.json)。这批裸 OLE 样本没有预览，本次成功均来自二进制解析，不计图片兜底为解析成功。

仍有明确边界：未知私有 MTCode、无法确认 Unicode 的字体位置、部分未支持模板（例如部分/圆角框和某些向量变体）、MTEF v0/1/2/4、未知结构记录、超限或损坏数据。实际 DOCX 中仍按原规则使用可用预览或明确占位。37 个样例全部通过不表示所有 MathType 文件均可转换。

前置标输出原生 `mmultiscripts`，缺席槽位使用 `none`。矩阵保留每条分隔线的顺序、线型及外边框；使用 MathML 单元格上的内联 CSS，让当前 MathML Core 浏览器也能显示分隔线。双箭头保留上下相向结构，并按记录规范化相对长短；CSS 补足当前字体无法拉伸箭头的问题。删除线同时保留 `menclose` 语义和可显示的 CSS 笔画。上述局部长度和线宽不追求旧 MathType 字体度量的逐像素复刻。

## 数据传递与诊断

路径为 `CFB/WMF → MTEF → texmath 0.13.2.2 + 本地窄补丁 Exp → MathML + LaTeX annotation`，不经 TeX 往返，也不修改 pandoc-types。Reader 写入 `Span`，类名包含 `legacy-math` 与 `inline` 或 `display`，MathML 放在其中的 `RawInline("html", ...)`。这一表示供本期 HTML/EPUB/JSON 管线使用；其他 Writer 不在验收范围。

texmath 补丁增加多组左右标、矩阵分隔线、相向双箭头、横向删除线四类 `Exp`，由 MTEF Reader 用同一表达树分别写成 MathML 和 LaTeX；TeX Writer 已覆盖这四类扩展，不将它们送往 OMML Writer。泛型遍历继续处理底数和槽位；不能表达这些结构的普通 Pandoc 行内降级会明确返回 `Nothing`。版本保持 `0.13.2.2`，原归档、补丁和修改后的归档分别锁定 SHA-256；不修改 pandoc-types，也不扩大成新的公式中间语言。

主要属性：

| 属性 | 含义 |
| --- | --- |
| `data-math-protocol` | 当前协议 `1` |
| `data-math-id` | 文档内每次引用的唯一标识 |
| `data-math-source` / `data-math-container` | 源部件及 `ole` / `wmf` 容器 |
| `data-mtef-version` / `data-math-producer` | MTEF 版本及生产者分类 |
| `data-math-status` | `converted`、`preview` 或 `failed`；资源阶段确认预览是否实际可显示 |
| `data-math-original` / `data-math-preview` | 诊断附件里的原始二进制与原预览路径 |
| `data-math-error` / `data-math-error-offset` | 稳定错误码与出错读取层内的字节位置 |
| `data-math-error-message` / `data-math-preview-error` | 解析失败与预览失败的分别说明 |

`--report` 保留 `source.json`、`normalized.json`、`diagnostics.json`、原始附件与 bundle 哈希清单。诊断事件为 `MATH_CONVERTED`、`MATH_PREVIEW_FALLBACK` 或 `MATH_FAILED`；包含来源、版本、原因和预览渲染器。普通 WMF/EMF 图片用 `METAFILE_CONVERTED` / `METAFILE_FAILED` 记录。

默认模式允许逐公式降级，并向 stderr 输出告警。原始公式和预览都不能使用时输出带错误原因的占位。`--strict` 将任何公式降级或无法显示的图片视为转换失败。

## 预览与资源边界

WMF 使用 `rtf.js 3.0.9` 的 WMFJS 与 `jsdom 26.1.0`；EMF 使用 `emf-to-png 0.2.1` 的 SVG 接口及其随包 WASM。Symbol 字体位置映射为 Unicode，未知字体/私有字形拒绝。EMF glyph-index、EMF+、位图与未支持记录保守拒绝；WMFJS 报告跳过绘制记录时也拒绝，避免把明显不完整的渲染当成成功。

SVG 检查元素、事件、外链、字体映射、尺寸、文本丢失和空结果。每个转换子进程最多 15 秒、192 MiB JavaScript 堆，输入 16 MiB、绘图尺寸上限 16384；WASM 内存另受渲染器配置约束。MTEF 最多 100000 条记录、128 层嵌套，CFB 检查循环链、大小和索引。

HTML 只复制最终引用的显示图片；EPUB 只打包 MathML、SVG 或已有可显示图片。原始 OLE/WMF/EMF 留在诊断附件，不放进阅读资源。`image/svg+xml` 与 MathML 清单登记由 EPUB Writer 完成，并经 EPUBCheck 验证。

依赖包和运行文件哈希见 [preview-dependencies.json](../build-support/legacy-math/preview-dependencies.json)，许可证见 [许可证说明](../licenses/legacy-math/README.md)。`emf-to-png` 的已发布 WASM 字节已锁定，但其上游构建脚本未固定 libemf2svg commit，因此无法声称第三方 WASM 已做从源码逐字节复现；本期使用的是锁定 npm 发行包。

## 脑图摘录边界

当前脑图仅对 Markdown 来源开启结构化公式摘录；DOCX/普通 EPUB 仍取文字。脑图 MathML 校验还会拒绝本期特殊排版使用的 CSS 和 `menclose`。因此转换结果可显示不等于摘录后已可显示；详见 [只读兼容性检查](legacy-math-test-report.md#摘录到脑图的当前边界)。旧 EBxx 已在转换时按字体记录解释为标准空白，后续无需重新解码。

## LaTeX 注释

成功解析的每条 OLE/WMF MTEF 公式均使用以下结构。`semantics` 的第一个子元素保留显示 MathML，第二个子元素提供不带 `$` 或 `\[` 定界符的 LaTeX 数学片段：

```xml
<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
  <semantics>
    <mfrac><mi>a</mi><mi>b</mi></mfrac>
    <annotation encoding="application/x-tex">\frac{a}{b}</annotation>
  </semantics>
</math>
```

LaTeX 从已解析的 MTEF 表达树生成，不是从 MathML 的显示文字猜测，也不声称恢复 MathType 编辑器原先的源码拼写。XML 序列化会转义 `&`、`<`、`>`；使用者应读取注释节点的 `textContent` 得到原始 LaTeX。样式处理、网站预览和 EPUB 均保留注释。原生 OMML 沿用 Pandoc 已有的注释路径；预览图片和解析失败的公式不生成虚假的 LaTeX。

普通分式、根式、上下标和矩阵使用 texmath 原有写法。前置标使用空基底及上下标，保持槽位和顺序；复杂矩阵用 `array` 保留逐条边线；相向双箭头保留方向、类型与相对长短，横向删除线保留删除线含义。若把这些片段单独交给 LaTeX 编译，需要根据内容加载宏包。覆盖本项目样本的 XeLaTeX / LuaLaTeX 配置如下（`mathtools` 提供上下方括号）：

```latex
\usepackage{amsmath,amssymb,mathtools,cancel}
\usepackage{unicode-math}  % XeLaTeX / LuaLaTeX 的 Unicode 数学支持
\usepackage{graphicx}       % 相向双箭头的相对缩放
\usepackage[normalem]{ulem} % 横向删除线
\usepackage{arydshln}       % 矩阵虚线和点线
```

这些宏包只用于独立编译注释；网站和 EPUB 仍直接显示 MathML。注释不会内嵌宏包或自定义命令定义，消费端须提供相应支持。MathJax、KaTeX 等实现的宏包兼容范围不同，不能仅凭存在 LaTeX 注释保证所有复杂公式都能在任意渲染器中等价显示。矩阵线型语法按 [arydshln 手册](https://tug.ctan.org/macros/latex/contrib/arydshln/arydshln-man.pdf)；局部笔画、箭头和间距不承诺逐像素一致。

本次源码、引擎哈希和验收记录见 [LaTeX 注释验收](legacy-math-tex-annotation.md)。

## 构建与验证

见 [构建说明](../build-support/legacy-math/README.md) 和 [验收报告](legacy-math-test-report.md)。

```sh
node tests/legacy-math.mjs
node scripts/test.mjs --engine=wasm --suite=all
```

公式测试需要 EPUBCheck 5.3.0；设置 `EPUBCHECK_JAR=/absolute/path/epubcheck.jar`。测试会生成受控 DOCX，并写入 `tests/results/legacy-math/`。公开样本来源、commit、版本、许可证和 SHA-256 记录在 `tests/fixtures/legacy-math/public/manifest.json`；构造样本由 `scripts/make-legacy-math-fixtures.mjs` 生成。
