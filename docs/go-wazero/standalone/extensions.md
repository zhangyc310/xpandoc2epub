# Go 单文件版增强与 docx-js 复核

[12 出版信息与资源完整性](../../epub-audit/publication/README.md) · 来源优先级、同名图片、封面与资源依赖图。

[10 图片与高级图形变换](../../epub-audit/geometry/README.md) · 角标像素、同名节点、跨组端口与无缓存组织图。

[09 嵌入对象与旧式对象降级](../../epub-audit/embedded-objects/README.md) · OLE、工作簿、旧公式和预览错配复测。

[08 复杂表格与跨屏阅读](../../epub-audit/tables/README.md) · 逻辑列、合并、边框与双端滚动实测。

[07 东亚排版与复杂文字方向](../../epub-audit/typography/README.md) · 注音、双向隔离、竖排与逐字边界。

[05 脚注、尾注与返回关系](../../epub-audit/notes/README.md) · 原稿引用图、双端编号、弹窗与回链复测。

[C08 混合组合、媒体关联、绘制顺序和凹形环绕](../../epub-audit/mixed/README.md) · Word 样本、实测证据与复测。

[C08 组合与画布子图、父子变换和同段多图环绕](../../epub-audit/composite/README.md) · Word 样本、四角测量与碰撞回归。

[C08 Word 浮动图、点击关系、文本框内图与正文环绕](../../epub-audit/floating/README.md) · 三阶段证据及故障注入。

[C08 超链接图片裁剪、旋转与翻转双引擎回归](../../epub-audit/linked-pictures/README.md) · 原稿、解包代码、截图与复测命令。

[Word 图片和 EPUB 无障碍审计](../../epub-audit/accessibility/README.md) · [修复对照](../../epub-audit/accessibility/changes.md) · [一键复测](../../epub-audit/accessibility/run.sh)

2026-12-27 在 macOS ARM64 验证。构建使用 Go 1.25.0 和 Node 25.1.0，运行采用 CGO_ENABLED=0、wazero 与 goja。内嵌 pandoc.wasm 与 dist/manifest.json 的 SHA-256 均为 `73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351`。未重新编译 Pandoc。

## 使用

在 docs/go-wazero/standalone 中执行。附件均为可选参数。

```bash
bash build.sh
./xpandoc input.docx -o book.epub --user-lua first.lua --user-lua second.lua --cover cover.jpg --report report
```

- [自定义 Lua](lua.go) 在内置样式过滤和可选 citeproc 之后、EPUB 清理和最终写出之前运行。通过独立 Pandoc WASM 实例执行 JSON → JSON，FORMAT 为 json。按参数顺序执行至多 16 个脚本，脚本在只读目录中重命名为 filter-00.lua 等。不能依赖原路径、任务目录中的媒体文件、外部程序或系统 Lua 模块。阶段限时 60 秒，标准输出限 128 MiB。请使用可信脚本，过滤器可改变全书内容。单个附件上限 8 MiB，连同封面、文献与 CSL 合计 32 MiB。
- [封面](main.go) 接受一张 PNG 或 JPEG，按内容识别并完整解码，至多 2400 万像素。由 Pandoc EPUB writer 写入封面页和 OPF。封面资源在 EPUB 内可能改名，测试按 OPF 指向的文件核对内容。
- [内容清理](clean.js) 复用网站 MathML 规则。SVG 另设白名单，允许文字路径、渐变、阴影和部分定位属性。清除脚本、事件属性及外部引用。无法解析的 SVG 或非法 MathML 可中止转换。其他原始块或行内标记会被移除并给出 RAW_REMOVED，外部或缺失图片回退到替代文字或占位。并非任意 HTML、CSS 或 SVG 的通用清理器。
- [成品检查](validate.js) 在字体嵌入之后、交付之前核查 mimetype、容器、OPF 清单、spine、导航项、NCX、章节及 SVG 资源、重复 ID、片段及常见 CSS url()。脚注和返回链接按实际目标检查。无法判断目标语义是否正确，也无法发现本应存在却完全缺失的返回链接。未做外部网址可访问性测试。

## 验证

```bash
CGO_ENABLED=0 go test .
CGO_ENABLED=0 go vet ./...
python3 attachments_test.py
python3 verify.py
bash ../cross/build.sh
bash ../cross/test-local.sh
```

- 单元测试、go vet、[附件回归](evidence/attachments.txt)和[25 项专项测试](results.json)通过。附件测试清空 PATH，覆盖两段有先后依赖的 Lua、脚本错误、PNG 实际字节、无效封面与失败后原输出不变。另测 JPEG 与 OPF 指向的图片逐字节相同。六个[交叉编译产物](evidence/SHA256SUMS)校验通过，仅执行 macOS ARM64 版本，本机交叉构建和 standalone 的 SHA-256 一致。
- [原 CLI 逐项对照](evidence/parity-all.json)使用本地 enhanced 目录的 cli.sh、compare.py、cases.txt 和 8 份 probe 样本。运行 `python3 evidence/compare_run.py --all` 会保留报告，并转发原比较器的非零退出码。11 份 source.json 与动态 CSS 一致，规范化后 10 份 EPUB 无剩余差异。REG-03 的 NoteWithLink 在原 CLI 中是空 href，当前版本转为 Span，保留文字及 xp-ref-1 回链，诊断 LINK_REMOVED。该项不计作一致，未放宽原比较规则。
- [解包与首屏记录](evidence/visual.txt)各行依次为样本、内联 SVG、MathML、img、a 数量和截图 SHA-256 前 12 位。无后缀为变更前，-new 为变更后，-js 为 docx-js。三组均对同一输入重新转换，使用本机 Chrome headless 打开解包的 ch001.xhtml，880×1200，设备比例 1。五组 Go 前后 PNG 均逐字节相同。两套引擎 C08/C09 各有 25/7 个 SVG。C10 两者 a 标签数为 34/33，未判定语义差异。docx-js 的标题、行距和分页有差异。EPUB 与 PNG 留在本机 evidence/local，不加入 Git。仅核对首屏，未逐页核查边界、裁切、重叠、实际脚注交互或运行 EPUBCheck。

## docx-js 是否也要开发

独立仓库 97f66bc69751f79049418896f30f8d2d0047ee82，使用 packages/sdk/bin/docx-js.mjs 和现有 SDK bundle。未修改该仓库。

| 项目 | 结论 |
|---|---|
| SVG 与 MathML | asset-pipeline/src/svg-sanitizer.ts 与 writers/src/shared/render-core.ts 已处理媒体、内联图及公式。建议共享异常样本做差异测试，未证明规则完全相同。 |
| 封面 | SDK 和 CLI 已支持，实测 --cover 生成带 cover-image 的 OPF，内置校验通过。 |
| 链接 | writers/src/epub/validate-epub.ts 已检查断链、NCX 顺序及导航目标。建议补同文档重复 ID 和本地 CSS 资源检查。 |
| Lua | sdk/src/adapters/sites-docx/pipeline.ts 明确返回 LUA_UNSUPPORTED。JS 转换钩子不执行 Pandoc Lua。仅有兼容既有脚本需求时才需要增加运行时或切换引擎。 |

[复测结果](evidence/docx-js.txt)来自 SDK 的 validateEpub。对 C08 的正常 docx-js EPUB 分别构造三个副本，向 ch001.xhtml 的 body 末尾插入两个相同 id 的 span、插入指向 #missing 的链接、或在样式表追加 p{background:url(missing.png)}。仅缺失片段返回 EPUB_LINK。正常文件和 JPEG 封面文件均无错误。
