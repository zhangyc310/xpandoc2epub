# C08 组合与画布子图、父子变换、同段多图环绕

[C08 混合组合、媒体关联、绘制顺序和凹形环绕](../mixed/README.md) · Word 样本、实测证据与复测。

## 原稿及方法

从 xpandoc 17f15e1、docx-js 8125fad、sites-docx 292b8b9 开始。先冻结 Word 原稿，再测转换结构、局部裁剪和四角位置，最后注入错位与遮挡。两份均经程序构造后由本机 Microsoft Word 16.118.1 打开、保存并关闭，以下为保存后 SHA-256。保留的 [Word 脚本](save.applescript) 仅供独立目录重新制样，日常复测不修改 DOCX。

|原稿与构造程序|有效内容|SHA-256|
|---|---|---|
|[layers.docx](layers.docx) · [create.py](create.py)|wpg:wgp 包含子图及 wpg:grpSp，wpc:wpc 包含子图及 wpg:wgp。各 3 个图片实例，共用媒体。|a4b236fe3b562ef9ba0c545680106c33a6cefb8192196fa67571af1d844f19c4|
|[flow.docx](flow.docx) · [flow.py](flow.py)|同段左紧密、右穿越两图，下一段居中上下型图片。三图均有点击关系和四边裁剪。|281bff7c0530a1cb8020fad206f1070999f5834175a5eac569a3c2bc8a109399|

[source.py](source.py) 直接读取 ZIP、Word XML 及关系，排除这两份文件的兼容副本。外组 10° 水平翻转，内组 330° 垂直翻转，子图 25°、15°、315°，左上右下裁剪 25%、10%、12%、15%。按每层 chOff、chExt、off、ext 建立齐次矩阵，先把子坐标映射到组尺寸，再绕中心翻转和旋转。以父矩阵左乘，得到相对外框的有序四角。[子图原稿数据](after/layers.json) · [环绕原稿数据](after/flow.json)。

[view.cjs](view.cjs) 使用 Chrome CDP DOM.getBoxModel 测量框的实际有序四角，单坐标允许 1 CSS px，四边裁剪比例容差 0.002。复用 oracle 的 spine 解析，核对正文顺序、媒体、浮动方向、polygon 生效、图片中心链接命中和居中误差（3 px）。逐行 DOM Range 与图片外接框、前后图外接框的两个方向交集均超过 1 px 时告警。禁用章节脚本和外部请求。320、390、768 px 分别测字号 100%、125%、150%、200%。

## 分阶段定位与提交

|问题|修复和回归|证据|
|---|---|---|
|纯图片组合的空 SVG 被序列化成自闭合标签，匹配跨到下一段，导致 JS EPUB XML 失败|docx-js d97fabf，drawing-processor.ts 同时识别自闭合和成对 SVG，增加连续段落测试|[真实错误](before/layers-js.log) · [独立 HTML](before/js.html) · [HTML 截图](before/standalone-html-390.png) · [结构恢复](structure/js/layers/EPUB/Text/ch001.xhtml)|
|Go 选择兼容预览，首组三图合成一张|xpandoc 387b3f4，standalone/forms.js 选取含图片的 WPG 分支，继续交由 Reader 解析|[原 EPUB](before/layers-go.epub) · [结构恢复](structure/go/layers/EPUB/text/ch001.xhtml)|
|上下型旋转图片靠左，满行容器的自动外边距无法对齐子图|docx-js 438a7b2、xpandoc 82ff06e，drawing-processor.ts 与 drawing.lua 清除先前浮动，按锚点明确设置行内对齐|[前 24/72 失败](flow-before/views.json) · [后 0/72](flow-after/views.json)|
|两端组合和画布只累计缩放与平移，忽略图片局部裁剪及父子旋转翻转|docx-js cd6ff6e、xpandoc b947ad1，svg-renderer.ts、drawing-processor.ts 和 drawing.lua 从局部中心及两个单位轴求 CSS 矩阵，在变换前独立裁剪媒体|[结构恢复后 144/144 失败](structure/views.json) · [最终双样本 0/216](after/views.json)|
|共用 Lua 同步|sites-docx e70f02c，核对 27 项资源、3022 项归档文件、WASM 分片及完整哈希，bundle cca80151783bc8e5|[同步](logs/sync.log) · [网站测试、类型检查与构建](logs/site.log)，未部署|

结构阶段两端均能输出六图，最大单坐标偏差 321.896 px，最终两端均小于 0.021 px。修复前 JS 没有可供 EPUBCheck 或阅读器使用的 layers EPUB，独立 HTML 只作定位。Go 预览降级使对象数量变化，[基线记录](before/views.json) 中按序比较的错位项不能逐一归因。最终 216 条为每端 6 个组合子图和 3 个浮动图各 12 条，未计入重复运行。

|引擎|组合图 390 px|上下型环绕 390 px|最终 EPUB|
|---|---|---|---|
|docx-js|[结构恢复](structure/layers-js-390.png) · [最终](after/layers-js-390.png)|[前](flow-before/flow-js-390.png) · [后](after/flow-js-390.png)|[组合](after/layers-js.epub) · [环绕](after/flow-js.epub)|
|Go|[预览](before/layers-go-390.png) · [结构恢复](structure/layers-go-390.png) · [最终](after/layers-go-390.png)|[前](flow-before/flow-go-390.png) · [后](after/flow-go-390.png)|[组合](after/layers-go.epub) · [环绕](after/flow-go.epub)|

每阶段保留可生成的 EPUB、解包文件、日志、320 px 200% 与 390 px 100% 截图。[最终 EPUBCheck 5.3.0](after/summary.json) 四本均零消息。WASM 仍为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351。

## 回归与限制

[negative.py](negative.py) 在临时章节副本联合注入去变换、错误裁剪、两图重合、子图位置偏移、丢失环绕轮廓、图文遮挡、错误居左。[结果](after/mutations.json) 每端 7 项，每项 12 条，目标告警 168/168，无漏检。附带的角点、碰撞告警不另计，干净对照零告警。联合注入不能证明故障彼此独立。

[JS 125 项](logs/js.log) · [11 包类型检查](logs/typecheck.log) · [Go 全包](logs/go.log) · [原有 C08](logs/c08.log) · [上轮浮动图](logs/floating.log) · [链接图片](logs/linked.log) · [独立复测](logs/repeat.log)。

本轮样本中紧密与穿越使用矩形轮廓，未证明凹多边形、透明空洞或任意层叠。未在正常样本发现遮挡，碰撞由注入验证。外接矩形对旋转图可能保守。子图坐标只验证当前图片组合，未证明混合矢量形状、连接线、文字及不同媒体的任意层级。Word 用于保存原稿，未将 Word 屏幕像素作为判据。

## 复测

在主仓库根目录使用项目已有 Node、Chrome、Playwright、Go、Python 3、lxml、NumPy 和锁定的 EPUBCheck。源码有变动时先构建两端。最后一条在新目录执行双引擎转换、检查及临时注入。

```bash
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
bash docs/epub-audit/composite/run.sh "$(mktemp -d)/books"
```
