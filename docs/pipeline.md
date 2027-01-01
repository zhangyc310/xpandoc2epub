# 转换流水线（DEV-07/08/09 子集）

包装器 `pandoc-plus` 在 **增强全部关闭** 时也走 A → 公式资源 → C，跳过 B 样式过滤；仍使用锁定的补丁 WASM。任一 `--preserve-*` / `--docx-font|color|size` 为真时，必须先握手 `manifest.extensions` 含 `docx_style_data`；官方未打补丁引擎继续 **退出码 3**，不会静默丢掉源样式。

样式握手成功或未请求样式增强时，按共享阶段在一次性 scratch 作业目录中执行。作业目录只挂载给 Wasmtime（`--dir=job::.`），插件树被复制进 `job/filters`，源 DOCX 只被复制、不被修改。

## 阶段

```text
A  input.docx -f docx[+docx_style_data] -t json --extract-media=assets -o source.json
B  source.json -f json -t json --lua-filter=filters/docx-style.lua
     -M docx-preserve-*  -M docx-size-mode  -M docx-scale-profile
     -M docx-base-size   -M 其余 profile 字段
     -M docx-style-css=styles.css -M docx-style-report=style-report.json
     -o normalized.json
M  normalized.json → 公式诊断、WMF/EMF 转 SVG → normalized.json / writer.json
C  writer.json -f json -t html5|epub3
     --math-method=mathml --resource-path=.
     [--css=styles.css]  -o output.html|output.epub
```

阶段 B 之后：若 Lua 只把 CSS 写在 Meta（`header-includes` / `docx-*-css` 等）而没有 `styles.css` 文件，包装器会抽出 CSS 再进入阶段 C。生产 HTML/EPUB 默认剥掉样式图调试字段与 `data-docx-*` 源属性；只有 profile `output.retainSourceDebugData: true` 时保留。

`--extract-media=assets` 得到的原始媒体与 OLE 附件留在诊断目录；HTML 只把最终引用的可显示图片复制到输出旁的 `assets/`；EPUB 由 Writer 打包。旧公式使用带来源的 `legacy-math` Span 传递 MathML，样式过滤不经 TeX 重写，详见 [公式说明](legacy-math.md)。EPUB 禁止 `file://`、`blob:` 和宿主绝对路径；`mimetype` 必须为第一项且存储（Pandoc 已如此，包装器再检查）。

## Profile 与 CLI

优先级：显式 CLI → 用户/内置 profile → 默认值。`--profile` 省略且 preserve 开启时用 `profiles/academic.yaml`。`--docx-font` 等别名与 `preserve*` 写入同一内部字段，再变成 Filter 的 `-M docx-preserve-font=true` 等；metadata **不能**冒充 `docx-style-source` Reader 协议字段。

## 预检（DEV-09 起点）

在调用 pandoc 之前对 DOCX ZIP **只读中央目录**（不解压条目）：

- 拒绝路径段 `..`、绝对路径、重复名歧义
- 输入 100MiB、未压缩总量 512MiB、单 XML 64MiB、条目 10000
- 加密 OOXML / OLE / 非 ZIP → 退出码 4
- 预算超限 → 退出码 7

## Bundle 与原子输出

作业目录（以及可选 `--report` 目录）写入：`source.json`、`normalized.json`、`styles.css`（若有）、`diagnostics.json`、带 SHA-256 的 `bundle-manifest.json`。成功时先写临时文件再 rename；失败不替换已有完好输出；永不覆盖输入 DOCX。
