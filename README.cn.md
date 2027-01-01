# xpandoc (`pandoc-plus`)

[自动化测试体系](docs/docx-epub-testing.md) · [Word 原稿三方属性对照与修复记录](docs/epub-audit/three-way/README.md) · [文档目录](docs/README.md)

[双引擎 EPUBCheck 与 18 个模块逐项对照](docs/epub-audit/README.md) · 130 份 DOCX、260 本 EPUB、114 个原稿子项及修复截图

> **基于魔改 Pandoc 3.13 WASM 与 Lua 样式滤镜引擎的高保真 `.docx → EPUB 3 / HTML5` 转换器——告别“转完就废”的电子书**

[English](README.md) | **中文**

![xpandoc：从 DOCX 到 EPUB 3 的高保真转换封面](docs/readme-images/hero-cover.jpg)

---

## 为什么选择 `xpandoc`？

你是不是也被“转完就废”的电子书转换器折磨过？

好不容易在 Word 里排好一份书稿、毕业论文、课程讲义或内部手册——标题层级清楚、重点明亮、表格工整，还有原生数据图表、中文拼音和一堆数学公式。结果一转成 EPUB 电子书，打开一看：

- 字体、配色、高亮全没了，变成光秃秃的黑白文字；
- 原生图表凭空消失，只剩 `[CHART]` 占位符；
- 数学公式不是丢了，就是糊成一团看不清；
- 合并表格、斜线表头直接散架错位；
- 中文拼音、带圈字符、竖排文本框、RTL 双向混排更是重灾区……

![普通转换工具 vs. xpandoc 还原效果对比示意图](docs/readme-images/compare-before-after.jpg)
*▲ 同样一份 Word 原稿，普通转换工具往往“扒光样式”，xpandoc 则致力于原汁原味还原精装阅读体验*

`xpandoc` 走了一条最难、也最硬核的路——**直接从转换引擎底层动手重造**，在 **Pandoc Haskell Reader + AST + Lua 滤镜** 链路中彻底解决难题，同时保持工程可验证、可追溯：

1. **绝不静默丢样式（`docx_style_data` 强制握手）**
   - 基于上游 **Pandoc 3.13**（`30b13546`）维护 **20 个底层源码补丁**（[`patches/0001`–`0020`](patches/README.md)），新增默认关闭的 `+docx_style_data` Reader 扩展。
   - [`pandoc-plus`](packages/cli/pandoc-plus.mjs) 启动时按 [`dist/manifest.json`](dist/manifest.json) 校验 WASM 哈希并执行 `docx_style_data` 握手——遇到未打补丁的原生 `pandoc` 直接退出码 `3` 报错，宁可停下来，绝不静默退化。
2. **13,200+ 行模块化 Lua / CSS 样式引擎**
   - **19 个 Lua 模块**（[`filters/docx-style.lua`](filters/docx-style.lua) + `filters/lib/*.lua`）、3 份样式表与可选离线预览脚本，像经验丰富的书籍装帧师一样，完整解算 `docDefaults → 样式 → basedOn → 直接格式` 继承链、主题色 `tint`/`shade`、相对字号守恒、矢量图表、域与引用以及东亚/RTL 排版。
3. **双引擎数学公式（OMML + 旧版 OLE / MTEF v3 & v5）**
   - 通过魔改 `texmath 0.13.3.3`（[`build-support/legacy-math/`](build-support/legacy-math/README.md)）直接在 Haskell 层解析 CFB `Equation Native` 与 WMF `AppsMFCC v1`，将旧版公式与原生 OMML 统一输出为结构化 **MathML + `application/x-tex` LaTeX 注释**；无法结构化时提供 WMF/EMF → SVG 预览兜底，并支持 `--strict` 严格门禁。
4. **安全预检与三阶段可审计管线**
   - 内置 ZIP/CFB/MTEF 体积与解压预算预检（[`preflight.mjs`](packages/cli/preflight.mjs)）、`--report` 导出完整中间产物（`source.json` / `normalized.json` / `styles.css` / `diagnostics.json`）及明确退出码规范（[`docs/exit-codes.md`](docs/exit-codes.md)）。

![xpandoc 三步转换流程：01 安全体检 → 02 深度解析 → 03 精装还原](docs/readme-images/pipeline-3steps.jpg)
*▲ 先做安全体检，再深度解析保留全部信息，最后按电子书阅读习惯精装输出 EPUB 3 / HTML5*

```text
  input.docx
      │
      ▼  [1] 安全预检 (packages/cli/preflight.mjs)
      │      ZIP 炸弹 / 路径穿越 / 加密 OLE / 解压预算检查
      ▼
  [2] 魔改 Pandoc 3.13 WASM (Wasmtime + +docx_style_data)
      │      OOXML Reader (补丁 0001–0020) + MTEF v3/v5 二进制公式解析
      ├──▶ source.json  (Pandoc AST + 完整 DOCX 样式与对象源数据)
      ▼
  [3] 19 模块 Lua 样式引擎 (filters/docx-style.lua + filters/lib/*)
      │      继承解算、主题色、字号守恒、SVG 图表、域与交叉引用、
      │      分节脚尾注、东亚排版与双向文字
      ├──▶ normalized.json + styles.css + diagnostics.json
      ▼
  output.epub (EPUB 3)  /  output.html (HTML5)
```

---

## 六大核心能力

![xpandoc 六大核心能力总览：字体配色、复杂表格、矢量图表、双核公式、目录脚注、中文多语](docs/readme-images/features-bento.jpg)
*▲ 一张图看懂 xpandoc 的六大硬核本领*

1. **字体、配色与字号“原汁原味”**：四槽中西文字体、主题色深浅变化、9+ 下划线与独立颜色、双删除线、荧光高亮、着重号、首字下沉、多级中文编号（`一、（一）1.（1）①`）与图片项目符号全保留；自带**字号守恒**模型，封面超大标题不会带跑偏正文字号。
2. **复杂表格不再散架**：横纵合并、跨页重复表头（`<thead>`）、嵌套表格、**斜线表头**（`tl2br`/`tr2bl`）、单元格竖排/旋转、斑马纹条件条纹、浮动表格与列对齐补齐统统拿下。
3. **Word 原生图表直转纯矢量 SVG**：无需打开 Excel，也不用手动截图！柱/条形、折线/面积、双轴组合、饼/圆环、散点/气泡图表直接按缓存数据渲染为清晰矢量 SVG。
4. **新老数学公式一网打尽**：原生 OMML 与旧版 **Equation Editor 3.0 / MathType（MTEF v3 & v5）** 统一输出结构化 **MathML + LaTeX 注释**；极端损坏对象提供 SVG 预览兜底，并可用 `--strict` 严格把关。
5. **双模目录、交叉引用与分节脚注**：默认 `reflow` 流式模式隐藏印刷页码、保留可点击跨章跳转与 `[1]` 索引回链；也可切换 `preserve` 保留原稿页码。脚注尾注保留 `①..⑤`、`i..iii` 原标号与双向返回，支持离线悬浮预览（或 `--no-note-preview` 输出纯静态 EPUB）。
6. **地道中文特排与全球多语言**：`w:ruby` 拼音指南、可选中复制的 `EQ` 圈字与上下合并字、双行合一、纵中横、竖排文本框、整书 `vertical-rl`（自动设置 `rtl` 翻页方向），以及阿拉伯语/希伯来语 `bidiVisual` 表格、中西文自动加空和泰语防拉裂保护。

---

## 真实文档视觉对比（18 组实测）

以下对比图均来自仓库 `probe/` 实测文档集（C01–C16）与 [`docs/docx 属性/`](docs/docx%20%E5%B1%9E%E6%80%A7/)，涵盖 **Microsoft Word 基准原稿**、**Apple Books / Calibre 9.14 真机阅读器** 与升级前后 EPUB 逐项核验。

### 第一组｜数学公式、原生图表与复杂图形

- **行内公式与带编号显示公式（`C13-01 / C13-02`，Apple Books 实测）**——行内分数不撑爆行距，独立公式居中，右对齐编号 `(1)`、`(2)` 稳稳落在右侧：

  ![数学公式实测：行内公式与带编号显示公式](docs/readme-images/proof-c13-math-basic.png)

- **嵌套分式、根式、矩阵、分段函数与微积分（`C13-03～05`，Apple Books 实测）**——三阶矩阵、分段函数大括号、积分、求和、极限与二重积分高清矢量渲染：

  ![数学公式实测：分式根式、矩阵、分段函数与微积分](docs/readme-images/proof-c13-math-advanced.png)

- **折线图与双轴柱线组合图（`C09-02`）**——无需 Excel 与截图，左轴“销售额”+右轴“增长率”直接转矢量 SVG：

  ![折线图与双轴组合图对比](docs/readme-images/proof-c09-combo.png)

- **饼图与圆环图（`C09-03`）**——扇区配色、内孔比例、图例顺序与百分比标签一一对应：

  ![饼图与圆环图对比](docs/readme-images/proof-c09-pie.png)

- **斜线表头复杂表格（`C07-05`）**——经典“部门 / 季度”斜线表头与左下角“反斜线单元格”几乎与 Word 无异：

  ![斜线表头表格对比](docs/readme-images/proof-c07-diagonal.png)

- **自由曲线、贝塞尔连接线与箭头（`C08-06`）**——折线多边形、曲线箭头、肘形连接线、双燕尾虚线箭头与弧形箭头：

  ![自由曲线与箭头对比](docs/readme-images/proof-c08-shapes.png)

### 第二组｜拼音、下划线、高亮、编号、目录与脚注

- **中文拼音指南与多音字注音（`C14 · A1`）**——升级前拼音与 12 个汉字全部消失，xpandoc 完整恢复全部 **11 组 `ruby/rt` 注音**（含多音字与词组“饕餮”）：

  ![中文拼音指南三栏对照](docs/readme-images/proof-c14-pinyin.png)

- **9 种下划线与独立颜色（`C01-03`）**——单线、双线、粗线、点线、波浪线、虚线、点划线、仅字下划线与红色单线：

  ![下划线类型对比](docs/readme-images/proof-c01-underline.png)

- **荧光突出显示与字符底纹（`C01-07`）**——黄/绿高亮与灰色、浅蓝底纹完整保留：

  ![突出显示与字符底纹对比](docs/readme-images/proof-c01-highlight.png)

- **地道中文五级编号（`C04-02`）**——`一、（一）1.（1）①` 层次分明：

  ![中文多级编号对比](docs/readme-images/proof-c04-numbering.png)

- **智能目录（`C10-01`）**——默认流式模式收起无用印刷页码，保留多级缩进与可点击跨章跳转（也可切回保留原稿页码模式）：

  ![目录对比](docs/readme-images/proof-c10-toc.png)

- **分节脚注与尾注（`C11`）**——升级前拍扁为普通蓝色 `1 2 3`；xpandoc 保留 `①..⑤` 与小写罗马数字 `i ii`，并生成“返回正文”双向回链：

  ![脚注与尾注三栏对照](docs/readme-images/proof-c11-notes.png)

### 第三组｜高难度中文特排与全球多语言

- **中文 `EQ` 域带圈/带框字符（`C14 · A2`）**——10 个原字全还原且**可选中、可复制、可全文检索**：

  ![C14 带框字符三栏对照](docs/docx%20%E5%B1%9E%E6%80%A7/C14-%E5%AF%B9%E7%85%A7/A2.png)

- **中文 `EQ` 域上下合并字符（`C14 · A5`）**——恢复两层叠字且复制粘贴无多余换行：

  ![C14 上下合并字符三栏对照](docs/docx%20%E5%B1%9E%E6%80%A7/C14-%E5%AF%B9%E7%85%A7/A5.png)

- **竖排文本框纵中横 & Calibre 9.14 全书 `vertical-rl` 分页实测（`C14`）**：

  ![C14 竖排框与纵中横](docs/docx%20%E5%B1%9E%E6%80%A7/C14-%E5%AF%B9%E7%85%A7/box.png)

  ![Calibre 9.14 竖排分页实测](docs/docx%20%E5%B1%9E%E6%80%A7/C14-%E5%AF%B9%E7%85%A7/calibre.png)

- **RTL 段落、`bidiVisual` 表格、自动加空与泰语防拉裂（`C16`）**：

  ![C16-01 RTL 段落与双向隔离](docs/docx%20%E5%B1%9E%E6%80%A7/C16-%E5%AF%B9%E7%85%A7/A1.png)

  ![C16-01 RTL bidiVisual 表格](docs/docx%20%E5%B1%9E%E6%80%A7/C16-%E5%AF%B9%E7%85%A7/A2.png)

  ![C16-02 中西文与阿语自动加空](docs/docx%20%E5%B1%9E%E6%80%A7/C16-%E5%AF%B9%E7%85%A7/A3.png)

  ![C16-03 印地语与泰语防拉裂保护](docs/docx%20%E5%B1%9E%E6%80%A7/C16-%E5%AF%B9%E7%85%A7/A4.png)

---

## 与其他 `docx → epub` 方案对比

| 能力维度 | **xpandoc (`pandoc-plus`)** | **原生 Pandoc** | **Mammoth.js** | **Calibre** | **LibreOffice Writer** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **样式继承与主题色** | 完整 `basedOn` + `tint`/`shade` + 字号守恒 | 默认丢弃行内字体、颜色与字号 | 主动剥离视觉样式 | 常规 CSS 生成较好 | 复杂样式继承易扁平化 |
| **复杂表格** | 合并、斜线表头、单元格旋转、`cnfStyle`、`gridAfter` | 基础合并；丢弃斜线与条件条纹 | 忽略边框、宽度与底纹 | 整体较好；斜线与浮动易偏移 | 嵌套/固定表格易错位截断 |
| **原生 DrawingML 图表** | **直接解析 `chartN.xml` 生成矢量 SVG** | 不支持（退化为 `[CHART]` 或丢弃） | 不支持 | 需依赖预先栅格化图片 | 需依赖预先栅格化图片 |
| **图形、文本框与 SmartArt** | 裁剪、旋转、链接文本框、SmartArt、艺术字 | 仅普通位图 | 仅基础图片与简单文本框 | 基础图文；SmartArt 常丢失 | 文本框与图形易错位或丢失 |
| **OMML + 旧版公式** | **OMML + MTEF v3/v5 → MathML + TeX**（含 SVG 兜底） | 仅 OMML（无 MTEF 解析器） | 核心不支持 | 依赖预览图或手工改书 | 部分损坏或丢公式 |
| **域与引用（`TOC`/`INDEX`/`REF`）** | **双模（`reflow`/`preserve`）**、`XE`、脏域兜底、空书签 | 基础目录/链接；丢 `INDEX`/`XE`/`DOCVARIABLE` | 仅基础超链接 | 支持目录；复杂 `INDEX`/`IF` 有限 | 仅基础目录/链接 |
| **分节脚尾注** | 分节脚注 + `sectEnd`/`docEnd` + 原生/悬浮预览 | 仅文档级注释 | 仅文末追加基础脚注 | 基础注释链接较好 | 分节尾注与自定义标号常失真 |
| **东亚排版与 RTL** | `ruby`、`EQ`、双行合一、`vertical-rl`、`bidiVisual`、泰语保护 | 极有限；缺失 `EQ`、双行合一、竖排、`bidiVisual` | 不支持 | 常需手工编辑书内 CSS/HTML | 拼音与竖排在 EPUB 导出中易损坏 |

---

## 快速开始

### 环境依赖

- **Node.js** `>= 20`
- **Wasmtime**（当前锁定验证版本 `48.0.1`，见 [`build-lock.json`](build-lock.json)）
- **魔改 `pandoc.wasm`**：仓库默认 gitignore `dist/*.wasm`。请按 [`docs/howto.md`](docs/howto.md) 使用锁定的 GHC-WASI `9.12.4.20260731` + `binaryen 132` 执行 `npm run build` 构建，或通过 `--wasm=/path/to/pandoc.wasm` 传入与 [`dist/manifest.json`](dist/manifest.json) 匹配的构建产物。

> **提示（老旧 `.doc` 文件）**：本工具仅支持现代 OOXML `.docx` 格式。如果你手头是旧版二进制 **`.doc`** 文档，**建议先用 Microsoft Word 打开并「另存为 `.docx`」**，再进行转换，即可解锁全部高保真排版能力。

### 安装与命令行使用

```bash
npm ci

# 转换为可回流 EPUB 3（自动匹配 epub profile）
node packages/cli/pandoc-plus.mjs tests/fixtures/minimal/hello.docx -o /tmp/hello.epub

# 域与引用模式切换：流式去页码（默认） vs 保留原稿页码
node packages/cli/pandoc-plus.mjs input.docx --profile=epub --field-page-mode=reflow -o /tmp/reflow.epub
node packages/cli/pandoc-plus.mjs input.docx --profile=epub --field-page-mode=preserve -o /tmp/preserve.epub

# 禁用预览脚本，输出纯静态无 JS 的 EPUB
node packages/cli/pandoc-plus.mjs input.docx --profile=epub --no-note-preview -o /tmp/noscript.epub

# 严格模式（公式/图片发生降级即退出 5）并导出完整中间诊断包
node packages/cli/pandoc-plus.mjs input.docx --profile=epub --strict --report=/tmp/report -o /tmp/strict.epub

# 启动本地 Web 试用服务
node web-demo/server.mjs   # 访问 http://127.0.0.1:8765/
```

### 常用参数与退出码

| 参数 | 说明 |
| :--- | :--- |
| `--profile=epub\|academic\|web` | 预设排版 Profile（也可传 YAML 路径）；`.epub` 输出默认 `epub`，其余默认 `academic` |
| `--preserve-font` / `--preserve-color` / `--preserve-font-size` / `--preserve-highlight` | 样式保留细粒度开关（默认开启；`--no-preserve` 关闭全部增强） |
| `--docx-size-mode=relative\|absolute\|off` | 字号缩放模式（配合 `--docx-scale-profile=root-rem\|container-em`、`--docx-base-size=12pt\|auto`） |
| `--field-page-mode=reflow\|preserve` | `reflow`（默认，隐藏印刷目录页码、索引生成可点击 `[1]`）或 `preserve` |
| `--note-preview` / `--no-note-preview` | 启停离线脚尾注悬浮/点按预览脚本（双向跳转链接始终保留） |
| `--strict` | 样式处理失败或任意公式/图片发生降级时直接失败（退出码 `5`） |
| `--report=PATH` | 导出 `source.json`、`normalized.json`、`styles.css`、`diagnostics.json` 与清单 |

退出码：`0` 成功 · `2` 参数错误 · `3` 引擎/握手不匹配 · `4` 安全预检失败 · `5` 转换/严格模式失败 · `6` 写入失败 · `7` 解压预算超限（详见 [`docs/exit-codes.md`](docs/exit-codes.md)）。

### 运行测试

```bash
# 运行 WASM 与 Lua 主测试套件
npm test

# 运行旧版二进制公式专项与 Pandoc 3.13 上游兼容测试
npm run test:legacy-math
npm run test:upstream-3.13

# 指定本机 EPUBCheck 5.3.0 运行校验（仓库不内置 epubcheck.jar）
EPUBCHECK_JAR=/absolute/path/to/epubcheck.jar npm run test:legacy-math
```

---

## DOCX 全属性支持明细

| 能力域 | 核心亮点 | 实现位置 |
| :--- | :--- | :--- |
| **字符格式** | 四槽字体、磅值/中文字号、9+ 下划线、双删除线、`w:position`、字距/缩放、高亮、边框、着重号、隐藏文字、文字效果 | 补丁 `0008` · `font.lua`, `color.lua`, `css.lua` |
| **段落排版** | 五种对齐、首行/悬挂缩进、固定/多倍行距、`contextualSpacing`、制表位与前导符、五边边框合并、首字下沉、避头尾 | 补丁 `0009` · `para.lua` |
| **样式与字号守恒** | `docDefaults`、防循环 `basedOn` 继承、toggle 反转、`tint`/`shade` 主题色、`relative` / `absolute` / `off` 缩放 | 补丁 `0002`, `0005` · `resolve.lua`, `size.lua`, `theme.lua` |
| **编号与列表** | 多级与中文列表（`一、（一）1.（1）①`）、`lvlOverride`、`isLgl`、Symbol/Wingdings 映射、`numPicBullet` 图片项目符号 | 补丁 `0011` · `numbering.lua` |
| **分节与页面语义** | 分节边界、`ColBrk`/`PageBrk`、多栏顺序回流、文档底色、页眉文字/图片水印 | 补丁 `0012` · `section.lua` |
| **复杂表格** | `gridSpan`/`vMerge`、`<thead>`、`cantSplit`、嵌套表、`tl2br`/`tr2bl` 斜线表头、单元格竖排/旋转、`tblpPr`、`cnfStyle` 条纹、`gridBefore`/`gridAfter` | 补丁 `0010`, `0013` · `table.lua` |
| **图片、图形与文本框** | `srcRect` 四边裁剪、旋转/翻转、DrawingML 形状/渐变/连接线、组合/画布、链接文本框、SmartArt、艺术字、VML | 补丁 `0014` · `drawing.lua` |
| **原生图表 → SVG** | 直接解析 `chartN.xml` 生成纯矢量 SVG（无需 Excel）：柱/条形、折线/面积、双轴组合、饼/圆环、散点/气泡 | 补丁 `0015` · `chart.lua` |
| **域与交叉引用** | `reflow` / `preserve` 双模：`TOC`、`STYLEREF`+`SEQ`、`REF`/`PAGEREF`、`INDEX`+`XE`、脏域兜底、`DOCVARIABLE`、`IF`、`MERGEFIELD`、空书签 | 补丁 `0016` · `fields.lua` |
| **脚注与尾注** | 分节脚注、`sectEnd`/`docEnd` 尾注、原标号保留（`①..⑤`、`i..iii`）、双向跳转、阅读器弹注兼容与可选预览 | 补丁 `0017` · `notes.lua`, `notes.js` |
| **双引擎数学公式** | 原生 OMML + 旧版 OLE Equation 3.0 / MathType MTEF v3/v5 & WMF `AppsMFCC v1` → MathML + `x-tex` + SVG 降级 | 补丁 `0006`, `0007` · `packages/legacy-math/` |
| **东亚与中文排版** | `w:ruby` 拼音、可选中复制的 `EQ` 圈字与上下合并、双行合一、纵中横、`sideways-lr`、整节/全书 `vertical-rl` | 补丁 `0018`, `0019` · `east-asian.lua`, `east-asian.css` |
| **国际化与双向混排** | `w:bidi` + `<span dir="ltr">` 隔离、`w:bidiVisual` RTL 表格、三槽 BCP 47 `lang`、`w:cs`/`szCs`、`autoSpaceDE`/`DN`、泰语防拉裂 | 补丁 `0020` · `resolve.lua`, `table.lua` |
| **元数据与安全** | `docProps/core.xml` → EPUB OPF 元数据；前缀无关 XML 命名空间匹配；ZIP/CFB/MTEF 预算限制 | 补丁 `0004`, `0016` · `preflight.mjs` |

<details>
<summary><strong>展开查看全部 OOXML 属性支持细节</strong></summary>

#### 1. 字符样式、继承链与主题色
- **四槽字体解析**：按字符脚本与 `w:hint` 精确分派 `ascii`、`eastAsia`、`hAnsi`、`cs` 四个字体槽，并支持主题字体引用（`majorHAnsi`、`minorEastAsia` 等）。
- **字符级属性**：半磅与中文字号映射；9+ 种下划线线型（单线/双线/粗线/点线/虚线/波浪线等）与独立颜色；单/双删除线；上下标与位置升降（`w:position`）；字符间距与水平缩放（`w:w`，通过 `@supports` 占位保护防重叠）；突出显示与字符底纹；字符边框；着重号（`w:em`）；隐藏文字（`w:vanish`）；大小写与小型大写；文字效果（阴影、轮廓、阴文、阳文）。
- **样式继承与主题变换**：完整解算 `docDefaults → 段落样式 → basedOn 继承链 → 字符样式 → 直接 rPr/pPr`，内置防循环保护、toggle 属性（粗体/斜体/大小写）反转、缺失父样式上下文保留（`0005`）及线性 sRGB 主题色 `tint`/`shade` 计算。
- **字号守恒模型**：支持 `--docx-size-mode=relative|absolute|off`、`--docx-scale-profile=root-rem|container-em` 与 `--docx-base-size=12pt|auto`，避免封面大字干扰正文基准。

#### 2. 段落排版、编号、分节与复杂表格
- **段落属性**：左/居中/右/两端/分散对齐；首行/悬挂与左右缩进；单倍/1.5倍/多倍/固定值/最小值行距；段前段后与 `contextualSpacing` 合并；左/居中/右/小数点制表位与前导符（`docx-tab`）；五边段落边框（相邻同边框合并）与底纹；孤行/与下段同页/段中不分页/段前分页；首字下沉（`w:framePr`）；中文避头尾与标点压缩；大纲级别（`outlineLvl`）。
- **编号与列表**：多级列表（`1 / 1.1 / 1.1.1`）、中文多级编号（`一、（一）1.（1）①`）、标题关联编号、跨节续编与 `lvlOverride` 重启、正规形式编号（`isLgl`）、Symbol/Wingdings 静态码表映射以及 `numPicBullet` 图片项目符号注入 `MediaBag`。
- **分节与页面语义**：保留分节边界、显式分栏/分页符（`ColBrk`/`PageBrk`）、多栏按阅读顺序回流为单栏、`<w:background>` 文档背景色以及页眉文字/图片水印（按流式顺序呈现，避免跨页裁字或遮挡正文）。
- **复杂表格**：`gridSpan` 与 `vMerge` 横纵合并；`tblHeader` 重复表头（`<thead>`）；`cantSplit` 防跨页断行；嵌套表格；斜线表头（`tl2br` / `tr2bl`）；单元格边距、垂直对齐与独立内层竖排/旋转容器（防撑宽整章）；固定与自适应列宽；浮动表格（`tblpPr`）；边框冲突解算、`tblLook`/`cnfStyle` 条件条纹与 `gridBefore`/`gridAfter` 列对齐补齐。

#### 3. 图形、原生图表与双引擎数学公式
- **图片、形状与文本框**：嵌入式与浮动环绕图片；`srcRect` 四边裁剪、旋转与翻转；DrawingML 预设形状、渐变填充、描边、自由曲线与连接线箭头；组合对象与绘图画布；文本框与链接文本框（`docx-txbx-p`）；SmartArt 节点与文本图形化；艺术字（`textPath` 拱形/波形/渐变）；VML 旧式形状。
- **原生 DrawingML 图表 → 纯矢量 SVG**：直接读取 `word/charts/chartN.xml` 缓存数据与主题色板（无需 Excel）：簇状/堆积/百分比堆积柱形图与条形图、带标记折线图与面积图、双轴柱线组合图、饼图与圆环图（`firstSliceAng` / `holeSize` / `explosion` / 引导线百分比标签）、散点图与气泡图（含 `smooth="1"` 平滑拟合线）、旋转轴标题、网格线、图例与数据标签。
- **双引擎公式**：
  - **OMML**：原生公式完整转换为 MathML + `application/x-tex` 注释。
  - **旧版二进制公式（`OLE Equation Editor 3.0` / `MathType MTEF v3 & v5` / `WMF AppsMFCC v1`）**：在 Haskell 层读取 CFB `Equation Native` 与 WMF 注释块（`0006`/`0007`），经魔改 `texmath 0.13.3.3` 直接转为结构化 MathML + LaTeX 注释；无法结构化时调用 WMF/EMF 渲染器（`rtf.js` / `emf-to-png`）生成自包含 SVG 预览，并在 `--strict` 模式下遇降级即拒绝退出码 `5`。

#### 4. 域、交叉引用、脚尾注与元数据
- **双模域引擎（默认 `--field-page-mode=reflow`，可选 `preserve`）**：
  - `TOC` 目录：保留多级缩进与跨章链接；`reflow` 下遵循 `\z`/`w:webHidden` 隐藏纸面页码与前导符，并杜绝嵌套 `<a>`。
  - `STYLEREF` + `SEQ` 图表题注；`REF` / `PAGEREF` 可点击交叉引用。
  - `INDEX` + `XE` 索引：`reflow` 下重构为 `[1], [2]` 可点击跳转 `#docx-xe-N`（`preserve` 下保留原稿页码）。
  - 外部超链接（`w:tooltip`）、用户命名空书签（插入点锚点）、`DATE`/`docProps`/`DOCVARIABLE` 脏域兜底、行内/表格计算域、隔离嵌套 `IF` 分支以及 `MERGEFIELD` 胶囊占位符。
- **脚注与尾注**：按 Word 分节收集脚注，按 `sectEnd` / `docEnd` 放置尾注；保留原稿编号格式（`①..⑤`、`i..iii`、`IV`）；完整双向跳转与返回链接；兼容阅读器原生弹注，并支持 `--note-preview` / `--no-note-preview` 切换离线悬浮预览脚本。
- **EPUB 元数据**：自动提取 `docProps/core.xml`（书名、作者、语言、主题、简介）写入 EPUB `content.opf`。

#### 5. 东亚特殊排版与全局国际化
- **中文 / 东亚排版**：`w:ruby` 拼音指南（按 `hps`/`hpsBaseText` 比例缩放）；`EQ` 域带框字符（圆/方/三角/菱形）与上下合并字符（保持连续正文可查找、可复制、无多余换行）；双行合一（基于 Unicode 东亚宽度的跨 run 字素簇估宽 + 5 种缩放括号）；纵中横（`text-combine-upright`）；横排左旋（`sideways-lr` + 回退）；竖排文本框（`eaVert` / `vertical-ideographic`）及整节/全书 `writing-mode: vertical-rl`（自动推断 OPF `page-progression-direction="rtl"`）。
- **RTL 与复杂脚本**：三态 `w:bidi` 继承 + 混排数字/拉丁文自动 `<span dir="ltr">` 隔离；`w:bidiVisual` RTL 表格列序翻转与 `w:start`/`w:end` 逻辑边框；三槽 BCP 47 `lang` 标记；`w:cs` 复杂脚本字体与 `szCs` 字号；`autoSpaceDE`/`autoSpaceDN` 中西文自动加空；泰语等无空格文字防两端对齐拉裂保护。

</details>

---

## 诚实边界与限制说明

- **不支持范围**：不直接处理旧版二进制 `.doc`（**建议先用 Microsoft Word 打开并另存为 `.docx`**）；不支持 DOCX 回写编辑；不执行 Word VBA 宏、不连接外部邮件合并数据源、不运行内嵌 Excel 公式重算（图表基于 OOXML 缓存数据渲染或输出降级诊断）。
- **可回流 EPUB 豁免项**：面向流式阅读体验，主动豁免纸张大小与方向、装订线、固定文档网格、自动页边行号、跨纸页脚注续接线、协作批注面板等纯印刷/编辑 UI 属性。
- **验收范围提示**：各特性域的已测边界与 `not-run` 说明见 [`docs/support-matrix.md`](docs/support-matrix.md) 及 [`docs/docx 属性/`](docs/docx%20%E5%B1%9E%E6%80%A7/) 专项报告（`dist/pandoc.wasm` 升级后未更新基线时 `PERF-06` 记为 `not-run`；外部 `EPUBCheck` 需通过 `EPUBCHECK_JAR` 指定）。

---

## 仓库目录导览

- [`patches/`](patches/README.md) — Pandoc 3.13 源码补丁队列（`0001–0020`）与 `series` 应用顺序
- [`filters/`](filters/docx-style.lua) — 19 个 Lua 样式与排版模块（含 CSS/JS 共 `13,238` 行）
- [`packages/cli/`](packages/cli/pandoc-plus.mjs) — `pandoc-plus` 包装 CLI、安全预检与三阶段管线
- [`packages/wasm-runner/`](packages/wasm-runner/pandoc-wasm-run.mjs) — 绑定 `dist/manifest.json` 的 `Wasmtime` 执行器
- [`packages/legacy-math/`](packages/legacy-math/resources.mjs) — WMF/EMF 预览降级与符号映射
- [`build-support/legacy-math/`](build-support/legacy-math/README.md) — 魔改 `texmath 0.13.3.3` 与冻结 GHC-WASI 构建输入
- [`profiles/`](profiles/epub.yaml) — 内置 `epub`、`academic`、`web` 配置文件与 Schema
- [`docs/`](docs/support-matrix.md) — [支持矩阵](docs/support-matrix.md)、[构建与测试指南](docs/howto.md)、[旧公式说明](docs/legacy-math.md)、[域与引用规范](docs/docx-fields-and-references.md)及各特性总控报告
