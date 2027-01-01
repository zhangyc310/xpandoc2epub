# C08 混合组合、媒体关联、绘制顺序和凹形环绕

基线为 xpandoc f7edd40、docx-js dba5c8e、sites-docx e70f02c。按原稿几何、实例与媒体关系、前后遮挡、真实文字行分开验收。复用 [组合图原稿提取](../composite/source.py) 和 [浏览器检查](../composite/view.cjs) 的 --mixed 模式，读取最终 Word XML，独立计算、再测双端真实 EPUB。未改动 P0 无障碍功能。

## 冻结样本

前三份经程序辅助构造并由本机 Microsoft Word 16.118.1 实际打开、保存和关闭。[构造](create.py) · [透明测试图](notch.cjs) · [凹口文档](notch.py) · [Word 自动化](save.applescript)。复测不启动 Word。重新制样请在独立目录进行，生成器采用排他创建。

|原稿|内容|SHA-256|
|---|---|---|
|[mix.docx](mix.docx)|组与画布各三图、两个矩形、一条带箭头直线。三份不同 PNG 在两组中循环换序，内层组与外层组独立变换。|40cf88cdad494e493ea2326148d396fc06753abe216a897842908c5d69bd6205|
|[contour.docx](contour.docx)|同段左 Tight、右 Through，两个镜像九点凹形轮廓，另含居中上下型图片。|bcbee47b55b41bc6007468767e637a1d332af32ab9213eea296c2b01ba4837b8|
|[notch.docx](notch.docx)|左右分段，透明凹口占宽度 2/3、高度 60%，验证实际进入凹口和避开实色。|a735b8779fccc711888dee1e917a362e9082730f4ba9d98ec01201b6f89b2dcb|
|[gap.docx](gap.docx)|从 mix 派生的[纯程序异常样本](gap.py)，首张图引用不存在的 rMissing，未送 Word 修复。|1b38449f7e929b211018095bbb02c6e082be5307b588fda9d558d291785b9985|

## 问题、源码与分阶段证据

1. **图形与连接线偏移**。旧形状分支只累计位移和缩放，图片已使用父级矩阵。docx-js 23e26a4 的 svg-renderer.ts 与 xpandoc d6054ef 的 filters/lib/drawing.lua 改为共用点映射，将原点和两个单位向量投影到父系，翻转只应用一次。无旋转且正向轴对齐时沿用原有字形拟合和描边单位。最初全矩阵方案触发[旧结构回归](logs/c08-geometry.log)，保留轴对齐路径后[未改旧断言即通过](logs/c08-axis.log)。
2. **缺图导致后续图片错位**。两端把解析成功的媒体压紧，但仍用原始图片序号分配位置。docx-js 260fb32 在 body-reader.ts、IR 与 drawing-processor.ts 保留原始位置到媒体索引的映射。xpandoc c52fccb 在 Go 嵌入的 forms.js 临时输入中排除确定缺失的组合嵌入引用，避免 Reader 几何和媒体序号分离。两端输出 COMPOSITE_MEDIA_MISSING，[JS 测试](logs/media-js.log) · [Go 报告摘录](logs/media-go.txt)。缺图本身不计成功，验收其余五图和降级诊断。
3. **层叠顺序**。原先整组 SVG 固定在所有图片下方。docx-js 5460f4e 和 xpandoc 67ca9da 按原稿顺序在可能重叠处拆分连续矢量层，各层独立维护箭头等定义。JS 仍经现有 SVG 安全清理。初版对不相交图也拆层，旧 SDK [25 个 SVG 断言失败](logs/pre-optimization.log)。现用已投影图片的累计包围框与带描边余量的形状包围框判断拆层，旧计数保持不变。[未优化版本](after/views.json) · [最终版本](final/views.json)。
4. **环绕能力验证**。两端原有 polygon 转换保留了左右凹口。首次 [contour 对照](final/contours.json) 中 48 次临时替换矩形均未改变换行，所以增加了 e59e481 的透明大凹口样本。[notch_audit.py](notch_audit.py) 由实际 PNG alpha 通道提取连续实色带并核验媒体哈希，[notch-view.cjs](notch-view.cjs) 逐行测量并临时替换为矩形后恢复。48 次均进入透明区域，JS 108、Go 102 个行片段，压住实色区域和矩形对照进入凹口均为零。[原稿](notch/source.json) · [行片段](notch/views.json)。本项未发现需要修改的引擎缺陷。
5. **检测器验证**。c28b6f2 的 [negative.py](negative.py) 在独立临时副本逐类改变遮挡顺序、反转端点、删除箭头、替换凹形轮廓、交换媒体。前四类每端各 12 条，96/96 目标告警。两次实际 EPUB 媒体交换均被原稿哈希检查拒绝。[结果](final/mutations.json) · [日志](logs/mutations.log)。

### 测量口径

Chrome 在 320、390、768 px 和字号 100%、125%、150%、200% 下测量。原稿父子齐次矩阵与 CDP 有序四角、SVG getScreenCTM 各自独立。[vector.cjs](vector.cjs) 测量矩形四角、直线有序端点、marker 引用和重叠中心 elementsFromPoint 次序。最大单坐标误差门限 1 CSS px。原稿路径、媒体摘要、角点与轮廓见 [mix](final/mix.json)、[gap](final/gap.json)、[contour](final/contour.json)。

|阶段|失败记录|说明|
|---|---:|---|
|[正常基线](before/views.json) + [异常基线](gap-before/views.json)|336/624|矢量最大单坐标偏差 228.372 px，缺图后图片偏差 243.582 px。错位也会影响中心命中，不能全归为层叠缺陷。|
|[坐标修复](geometry/views.json)|144/624|形状与箭头几何恢复，仍有后续两图错位和层叠问题。|
|[媒体修复](media/views.json)|72/624|缺图位置单独验收该处只有矩形，其余场景验证两层都存在及前后次序。|
|[最终](final/views.json)|0/624|288 条矢量、264 条图片、72 条环绕。矢量最大偏差 0.007566 px，图片最大偏差 0.020244 px。|
|[透明凹口补测](notch/views.json)|0/48|修复后补充，未制作独立的修复前版本。|

每个阶段保存实际 EPUB、解包目录、日志和截图。最终 8 本 EPUBCheck 5.3.0 零消息，[六本主样本报告](final/summary.json) · [两本凹口报告](notch/summary.json)。Go 以 CGO_ENABLED=0 重建，实际 WASM SHA-256 为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351。

|引擎|混合图解包 XHTML|390 px 截图|最终 EPUB|
|---|---|---|---|
|docx-js|[前](before/js/mix/EPUB/Text/ch001.xhtml) · [后](final/js/mix/EPUB/Text/ch001.xhtml)|[前](before/mix-js-390.png) · [后](final/mix-js-390.png) · [环绕](notch/js-390.png)|[组合](final/mix-js.epub) · [断链](final/gap-js.epub) · [同段](final/contour-js.epub) · [凹口](notch/notch-js.epub)|
|Go|[前](before/go/mix/EPUB/text/ch001.xhtml) · [后](final/go/mix/EPUB/text/ch001.xhtml)|[前](before/mix-go-390.png) · [后](final/mix-go-390.png) · [环绕](notch/go-390.png)|[组合](final/mix-go.epub) · [断链](final/gap-go.epub) · [同段](final/contour-go.epub) · [凹口](notch/notch-go.epub)|

## 回归与复测

[JS 128 项](logs/js.log) · [11 包类型检查](logs/typecheck.log) · [Go 全包](logs/go.log) · [C08](logs/c08.log) · [上轮组合](logs/composite.log) · [浮动图](logs/floating.log) · [链接图片](logs/links.log) · [独立复跑](logs/repeat.log)。网站 ade2086 同步共用 Lua，核验 27 项资源、3022 项源码归档、完整分片哈希，bundle aae1ea1b2ed3e84f。[同步](logs/sync.log) · [网站测试、类型检查和构建](logs/site.log)。未部署。

使用项目已有 Node、Playwright、Chrome、Go、Python 3、lxml、NumPy、Pillow、Java 和锁定 EPUBCheck。源码变化后先构建，最后一条用新目录复测全部四份输入。

```bash
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
bash docs/epub-audit/mixed/run.sh "$(mktemp -d)/books"
```

边界包括组内顺序与指定中心采样、直线连接器、两种镜像凹形、多媒体及缺失关系。未证明跨独立浮动对象的 relativeHeight、behindDoc、曲线连接、文字和阴影的完整像素遮挡、任意透明空洞、所有损坏资源或其他阅读器兼容性。Word 用于保存样本，未做 Word 窗口像素比对。
