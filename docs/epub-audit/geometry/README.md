# 10 图片与高级图形变换

[网站组织图同步实测](website/README.md) · [Word、网站、docx-js、Go 四栏截图](website/compare.html)

**当前结论见 [Microsoft Word 实际渲染复验](word/README.md) · [三栏截图](word/compare.html) · [更新后的 33 项验收](geometry.csv)。**

双端已补绘无缓存组织图，修正嵌套旋转和图文基线。此前 XML 模型未识别的斜切现已通过 Word PDF 实测四角复核。

## 上一轮历史记录（已由上述复验更新）

[上一轮逐项结果](after/geometry.csv) · [开发方案、来源和复测方法](plan.md) · [基线](before/summary.json) · [修复后](after/summary.json) · [独立重跑](regression/replay.json) · [引擎哈希](hashes.txt)

本机 darwin/arm64。专项 26 项通过，覆盖 6 个图片实例、6 个叠放或线条实例、4 个画布节点、4 条显式连接、4 条组织关系与左右两种凹口。按原稿对象计一次，不乘引擎、视口或字号。基线有 2 条路径和 4 条可见关系不满足要求。没有把无缓存原图的像素位置计入通过。

## 首次出错位置及修复

- 两段式路径。JS 的 presetGeomSvg 将 bentConnector2 和 curvedConnector2 套用三段式分支，Lua 的 preset_geom_svg 落入矩形兜底。保留原端口 ID、父变换及箭头方向的验收，修正为单折点与末端垂直的三次贝塞尔曲线。此处按输入显式路径绘制，不自动重连。画布两处“复核”分别在组内和组外，按位置和尺寸区分。
- 无缓存组织图。JS 读取时重复拼接外层 dgm:t 和内部 a:t，且跳过 asst。WASM 的 fallbackTexts 只取一般节点，Lua 将它们平铺，缺失助理和可见层级。JS 过滤非叶文本并保留助理。对可以可靠描述的组织关系，JS 在绘图处理阶段、Go 在送入 WASM 的临时副本中使用可回流关系文字。保留有缓存绘图。Go 输入增加中文正文后样本语言由 en-US 变成 zh-CN，书名仍为 ports。未改 WASM、Lua 安全限制或 goja 预算。

|同设置对照|修复前|修复后|
|---|---|---|
|JS 320 px 200%|[截图](before/ports-js-320.png) · [XHTML](before/ports-js.xhtml)|[截图](after/ports-js-320.png) · [XHTML](after/ports-js.xhtml)|
|Go 390 px 100%|[截图](before/ports-go-390.png) · [XHTML](before/ports-go.xhtml)|[截图](after/ports-go-390.png) · [XHTML](after/ports-go.xhtml)|
|图片 390 px 100%|[JS](before/tiles-js-390.png) · [Go](before/tiles-go-390.png)|[JS](after/tiles-js-390.png) · [Go](after/tiles-go-390.png)|

前后目录各留 4 本原始 EPUB、正文解包副本、8 张截图以及测量数据。图片样本两端正文和 CSS 未变，4 对截图逐像素相同。Go 包内 OPF 和 NCX 存在差异，未以整包相等代替语义验收。端口样本两端正文和样式发生变化。对比 [原路径判定](before/ports.json) 与 [修复后端口坐标](after/ports.json)。

## 实测记录

- Chrome 159.0.8154.113 加载解包章节，禁用页面脚本和 HTTP 请求。320、390、768 px 各 100%、125%、150%、200%，以 16px 为基准。[48 组正文边界](after/bounds.json) 未见越界、图文覆盖或标签超出矩形。[288 条几何记录](after/views.json) 零异常，图片四角最大偏差 0.0202 CSS px。[96 个角标色点](after/pixels.json) 全部匹配，采样限于两个截图设置。[凹口 48 条](regression/notch-views.json) 验证行框进入透明区域且不接触实色。
- [次序颠倒、图层互换](after/injections.json) 各命中 24/24，另各 264 个非目标对象未误报。对临时 SVG 副本篡改曲线终点，两端 2/2 检出。总计命中 50，漏检 0，阴性对照误报 0。连接错位按每端一次结构检查计数。
- 修复后唯一输入 14 份，28 本双端产物全部通过 EPUBCheck 5.3.0，零消息。由新样本 4 本及 [组合](regression/final-composite.json)、[混排](regression/final-mixed.json)、[凹口](regression/final-mixed-notch.json)、[浮图](regression/final-floating.json)、[同段](regression/final-floating-wrap.json)、[链接](regression/link.json)、[组织图与 C08](regression/rel2-graph.json)、[回路](regression/rel2-loop.json) 共 24 本组成。基线、重跑和故障副本不重复计入。旧组织图检查器原来只解平移，已兼容六参数矩阵并复测 [34 条](regression/graph-relations.csv) 与 [48 条](regression/loop-relations.csv)。保留有链接图片目标和环绕回归。
- 绘图测试 9/9，Lua 探针 20/20，CGO_ENABLED=0 go test ./... 通过。网站同步资源包 76270e0cb780cde5，按 build-lock.json 指定的 upstream-3.13 和项目源逐文件核对压缩包 3022 项，类型检查、npm test、构建通过。网站只同步共用连接符滤镜，不包含 Go 独有预处理。未推送、未部署。

## 边界

- **失败**　本次最终受测项 0。**源稿缺失**　ports 人为移除显示缓存，gap 刻意缺失一项媒体关系，原图像素与缺失媒体不计通过。
- **允许差异**　以可读关系替代无缓存布局，正文可重新换行。**未知**　缺缓存时原始坐标和绕线路径无法从节点关系唯一确定。混用多个有缓存及无缓存图、重复引用同一数据部件、SmartArt 同名歧义、矛盾端口与复杂路由未证明。Go 仅对没有 diagramDrawing 关系且模型无 dataModelExt 的可识别正文图执行此次降级。
- **未执行**　真实用户稿、新 Word 另存、桌面 Word 像素对照、其他阅读器、网站线上转换和跨平台。**不适用**　纸张分页、页眉页脚独有声明、无障碍专项与编辑操作。两份新稿没有需要点击的超链接。
