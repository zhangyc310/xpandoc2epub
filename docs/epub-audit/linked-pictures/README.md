# C08 超链接内的图片裁剪、旋转和翻转

[C08 Word 浮动图、点击关系、文本框内图与正文环绕](../floating/README.md) · 三阶段证据及故障注入。

[原稿](links.docx)由 [sample.py](sample.py) 从已有 Word 样本提取图片并构造配对段落，未经过 Word 重存。SHA-256 为 `52f6eb0649142dad69ef6bc0bbec2a14c6e9dfbadb27d29c7ceeffd4fd1c7504`。四组分别为裁剪、旋转 30° 并水平翻转、两者叠加、普通图片。每组保持媒体和尺寸一致，仅改变链接包裹。生成器拒绝覆盖样本。

## 定位与修复

两端原先均保留链接和图片，但段落级绘图处理跳过了链接内的图片。原稿裁剪左 25%、上 10%、下 15% 在带链接版本丢失，旋转翻转也失效。EPUBCheck 未报告这些差异。

|仓库|基线 → 修复|处理|
|---|---|---|
|docx-js|5bf293e → cc842c8|drawing-processor.ts 复用图片布局逻辑，按顺序消费链接子图，保留文字和目标。drawings.test.mjs 覆盖混排|
|xpandoc|2bc62b6 → d779c18|filters/lib/drawing.lua 用绘图 ID 为 Link 直接 Image 子项调用原渲染器，保留链接。随提交保存双端回归|
|sites-docx|29b2a2b → a667a30|同步 Lua、清单和源码包，核验分片、27 项资源、3022 项归档内容。bundle 为 b77bff5c8e778584，未部署|

Go 以 CGO_ENABLED=0 重建，使用实际 pandoc.wasm，SHA-256 为 `73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351`。

## 检查与证据

[check.py](check.py) 从 ZIP 直接读取 [Word 属性和关系](after/source.json)，复用 oracle 的 spine 解析并核对媒体。[view.cjs](view.cjs) 在 Chrome 测量裁剪、变换矩阵、尺寸、边界、重叠和中心点链接命中，禁止外网导航。宽度 320、390、768 px 各测字号 100%、125%、150%、200%。每端 8 张图 × 12 个条件。下表为失败测量数，三张带变换的链接图各失败 12 次。

|引擎|修复前|修复后|解包 XHTML|390 px 截图|
|---|---|---|---|---|
|docx-js|36/96|0/96|[前](before/js/EPUB/Text/ch001.xhtml) · [后](after/js/EPUB/Text/ch001.xhtml)|[前](before/js-390.png) · [后](after/js-390.png)|
|Go + wazero|36/96|0/96|[前](before/go/EPUB/text/ch001.xhtml) · [后](after/go/EPUB/text/ch001.xhtml)|[前](before/go-390.png) · [后](after/go-390.png)|

[修复前逐项记录](before/views.json) · [修复后逐项记录](after/views.json) · [独立复跑](repeat.log)。96 条无链接对照的尺寸、裁剪与矩阵未变。两目录另有 320 px 放大截图、实际 EPUB 和 EPUBCheck 5.3.0 [前](before/summary.json) / [后](after/summary.json) 报告，四本均零消息。

[C08](c08.log) 102 个对象、306 条测量零问题，每端检出 8 项注入。[JS 回归](js-regression.log) 106 项通过，[Go 测试](go-test.log) 和 [网站测试、类型检查及构建](site.log) 通过。专项仅验证直接包裹的行内图，不推及多层域、浮动组合或外部目标响应。

## 复测

在主仓库根目录使用已有 Node 25.1+、Playwright、Chrome、Python 3 与 lxml、Go 和锁定的 EPUBCheck 环境。首次或源码变动后执行前两条构建命令。最后一条在新目录生成双端 EPUB 并执行规范及浏览器检查，失败返回非零。

```bash
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
bash docs/epub-audit/linked-pictures/run.sh "$(mktemp -d)/books"
```
