# 协议 `docx-style-source` 1.0

状态：Lua Resolver P0 已按本文件实现。Reader 采集仍由 Haskell 补丁负责；本文件冻结 Filter 消费的字段与语义。

## 标识

| 项 | 值 |
| --- | --- |
| 协议名 | `docx-style-source` |
| 版本 | `1.0`（同一 major 1.x 可加字段） |
| 未知 major | 拒绝解析，不生成 CSS，AST 恒等 |
| 不等于 | Pandoc JSON AST API 版本 |
| Reader 扩展名（拟） | `docx_style_data`（默认关闭） |

Lua 入口同时接受 Meta 键 `docx-style-source` 与 `docx_style_source`。若 Meta 缺失、协议名未知、或 major ≠ 1：结构化诊断，**不生成 CSS**，不把正文改写成“看起来有样式”的 Span。preserve 已请求且协议缺失时诊断为 `error`。

整数源值用带单位含义的字符串保存（例如半磅 `"24"`）。

## Meta 载荷

```text
{
  protocol: "docx-style-source",
  version: "1.0",
  docDefaults: { rPr: { ...source rPr object... } },
  styles: {
    "<styleId>": {
      id, name, type: "paragraph"|"character"|"table"|"numbering",
      basedOn, linked,
      rPr: {...},
      pPr: { pStyle, numId, ilvl },
      tblStylePr: { firstRow: { rPr }, band1Horz: { rPr }, ... }  -- optional, table styles
    }
  },
  theme: {
    fonts: { major: { latin, ea, cs }, minor: { latin, ea, cs } },
    colors: { dk1, lt1, dk2, lt2, accent1..accent6, hlink, folHlink } as RRGGBB,
    colorMap: optional aliases
  },
  contexts: {
    "<ctxId>": {
      part, paraStyle, charStyle, tblStyle, cnf,
      gridRow, gridCol, numId, ilvl,
      inTable, isFirstRow, isLastRow, isFirstCol, isLastCol, isBandN, isBand1,
      markRpr  -- paragraph-mark rPr; stored, not applied to body
    }
  },
  numbering: { "<numId>": { levels: { "<ilvl>": { rPr, pPr } } } }  -- rPr is SYMBOL only
}
```

`rPr` 可含 `rFonts`（ascii / hAnsi / eastAsia / cs 及对应 theme、hint）、`sz` / `szCs`（半磅字面）、`color`（val / themeColor / themeTint / themeShade）、`highlight`、`shd`、`cs` / `rtl` / `lang` / `rStyle`。`w:color` 上 themeColor 存在则有效 RGB **忽略 val**（val 仍保留为源）。`link` 不是 `basedOn`。

## Run Attr

```text
Span ("", ["docx-source-run"], [
  ("data-docx-rid", "r000017"),
  ("data-docx-context", "ctx000003"),
  ("data-docx-font-ascii", "Times New Roman"),
  ("data-docx-size-hp", "24"),
  ("data-docx-color", "FF0000")
]) [Str "Hello"]
```

字符串属性（缺省 = 本层 missing，不是 0，也不是 auto）：

| 组 | 属性 |
| --- | --- |
| 来源 | `data-docx-rid`, `data-docx-context` |
| 字体 | `data-docx-font-ascii`, `hAnsi`, `eastAsia`, `cs` 及对应 `*-theme`；`data-docx-hint`, `data-docx-lang`, `data-docx-cs`, `data-docx-rtl` |
| 字号 | `data-docx-size-hp`, `data-docx-size-cs-hp`（半磅字面，如 `"24"`） |
| 颜色 | `data-docx-color`, `data-docx-color-theme`, `data-docx-color-tint`, `data-docx-color-shade`, `data-docx-color-auto` (`"true"`) |
| 高亮 | `data-docx-highlight`（名或 `"none"`） |
| 底纹 | `data-docx-shd-val/fill/color` 及 theme-fill / theme-color / tint / shade |
| 样式 | `data-docx-rstyle` |

规范化后：class `docx-normalized-run` + 稳定 `docx-s-<hash>`（canonical 声明排序后 sha1 的 8 位 hex）。保留 `data-docx-rid` 及全部 `data-docx-*` 源属性。已含 `docx-normalized-run` 的 Span **第二次必须恒等**（不加 Span、不重复乘字号）。

## 继承（正文，非段落标记、非编号符号）

每属性独立覆盖：

1. `docDefaults` rPr
2. 表格样式 rPr 及匹配的条件 rPr（仅当 context 标志/cnf 命中）
3. 段落样式 rPr（`basedOn` 链，仅同 type）
4. 字符样式 rPr（`basedOn` 链，仅同 type；`data-docx-rstyle` / `charStyle`）
5. 直接 run rPr（Span 属性）

- `basedOn` 缺父 = 根；环与深度 128 诊断后停止
- `pPr/rPr`（`markRpr`）只存储，不套到 `w:t`
- numbering `lvl/rPr` 只作用于符号
- 显式 `auto` 色不是 missing；`highlight=none` 是显式清除
- 同时有 tint 与 shade：只用 tint（Word）
- tint/shade：Word HSL 亮度（`L' = L*t+(1-t)` / `L' = L*t`），algorithmVersion `word-hsl-luminance-1`
  - 冻结金样：`4F81BD` + tint `99` → `95B3D7`；`C0504D` + shade `BF` → `943634`
- 缺主题 + 有 themeColor：unresolved，不设黑；若有 val 可 `used-explicit-fallback`

表格条件 ISO 后覆盖先：整表 → 列条纹 → 行条纹 → 首/末行 → 首/末列 → 四角。`tblStylePr` 为 1.x 可选字段。

## 字号

- hp/2 = pt。基准：显式 `-M docx-base-size` > profile > auto
- auto：正文段落 run 按**字符权重**多数；排除 Header / Note / Code / Table / Math。不足则 `BASE_SIZE_FALLBACK` 12pt。猜测不写回源属性
- `root-rem`：`(pt/base) rem`（18/12 = 1.5rem）
- `container-em`：相对锁定父级：Header 任意级 1.5、Body 1。标题 18pt / 基准 12 → 标题内同字号 **1em**（不是 2.25）；标题内 12pt → `0.6667em`
- 已在 Superscript/Subscript 内：不再输出 font-size（避免双缩）
- `docx-size-mode=off`：无 font-size；`absolute`：pt + class `docx-size-absolute`
- 禁止 NaN/Infinity；非法 0/负数诊断

## 字体 / 颜色 / CSS

- 四槽位保留。source：CSS-escaped `font-family`；按脚本切分且不拆字素 / emoji ZWJ；相邻同槽合并。reader：不强制源字体
- 禁止 `@font-face` 与 `url()`。转义 `"\`、`\`、`;`
- source 色：有效 `#RRGGBB`。reader：auto/正文默认不强制；显式非 auto RGB 在 preserve-color 下仍输出
- 高亮覆盖 run 底纹背景；仅 solid/clear 底纹；图案 `unsupported`
- 相同 canonical 声明去重为 `docx-s-` + sha1 8 hex
- CSS 写入 Meta `docx-style-css`；若 `-M docx-style-css=styles.css` 则尝试写文件，WASI 失败时保留 Meta 并诊断

## Filter 配置（Meta / `-M`）

`docx-preserve-font|color|size|highlight`，`docx-scale-profile=root-rem|container-em`，`docx-base-size`，`docx-size-mode=relative|absolute|off`，`docx-font-mode=source|reader`，`docx-color-mode=source|reader`，`docx-strict`（未解析的已请求属性升为 error，仍不编造）。

preserve-font 且未写 font-mode 时默认 source。
