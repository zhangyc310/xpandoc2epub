# Word SmartArt、绘图与锚点三方审计

[C08 混合组合、媒体关联、绘制顺序和凹形环绕](../mixed/README.md) · Word 样本、实测证据与复测。

[C08 组合与画布子图、父子变换和同段多图环绕](../composite/README.md) · Word 样本、四角测量与碰撞回归。

[C08 Word 浮动图、点击关系、文本框内图与正文环绕](../floating/README.md) · 三阶段证据及故障注入。

[C08 超链接图片裁剪、旋转与翻转双引擎回归](../linked-pictures/README.md) · 原稿、解包代码、截图与复测命令。

本轮针对本机 `probe/C08-图片与绘图.docx`。原稿有 46 个 DrawingML 和 5 个 VML 顶层对象。两个 EPUB 各有 25 个 SVG、18 张图片和 11 个文本框。两组组合图形和一个绘图画布各自另有一个图片层，因此每端 54 个渲染节点对应 51 个原稿对象。未发现整对象遗漏、重复或锚点顺序改变。

## 方案与证据

1. [独立提取与对照](../oracle/drawing_audit.py) 直接解析 DOCX 的正文、关系文件、图示数据和绘图缓存。沿正文顺序进入表格，跳过已经计入对象的内部段落。记录源 ID、段落、定位形式、图形属性和相邻文字。见 [Word 对象树](after/word.json)。
2. 沿 EPUB spine 解包定位。结合顺序、前后各最多 10 个规范化字符、媒体 SHA-256、对象文字与几何做交叉确认。见 [修复前](before/objects.csv) 和 [修复后](after/objects.csv) 的 102 条记录。两份 CSV 字节一致，说明修复保留了已提取的对象内容及顺序。
3. [Chrome 检查器](../oracle/drawing-view.cjs) 打开解包后的实际 XHTML 与 CSS，禁用页面脚本和网络。每个宽度重置滚动位置，采集正文文本节点的 Range、SVG 文字、图片变换和表格边界。检查水平可达性、不同顶层对象相交、正文遮挡、文本框横向溢出、SVG 文字越界与相交等。边界及碰撞容差 1 CSS px。单独按组内坐标检查配套图片层。详见 [原始测量](after/boxes.json)。
4. [故障注入](../oracle/drawing_negative.py) 在内存中分别删除、复制对象，破坏锚点、图片摘要、箭头、链接框文字、SmartArt 节点及组合变换。两端各 8 项均被拒绝。另测两层树及重复父节点拒绝。

| 对象编号 | 核对方法与结论 |
|---|---|
| 42 SmartArt | 解析 dm、lo、qs、cs 关系，沿 parOf 算父子和同级顺序，经 presOf 与绘图缓存核对文字和位置。三个同级节点“需求、设计、实现”均存在，输出矩形位置、尺寸、文字居中及前景背景区分通过。[JS](after/js43.png) · [Go](after/go43.png) |
| 30–33、46、51 连接线 | 核对 SVG marker 引用、端别、类型和方向，以及直线、折线和曲线端点。画布“开始→处理→结束”的两条线没有显式连接 ID，按相邻形状边中点验证几何连接。[JS](after/js47.png) · [Go](after/go47.png) |
| 36、37、46 组合和画布 | 用组内 chOff、chExt 与外层坐标递归计算子图形位置，核对嵌套组合、文字、形状及图片层实际位置。[JS](after/js35.png) · [Go](after/go35.png) |
| 39、40 链接文本框 | 核对源链 ID 19 和后继序号 1，按阅读顺序合并两框文字后与源内容比较，未发现截断或重复。[JS](after/js40.png) · [Go](after/go40.png) |
| 15–20 图片 | 逐图检查媒体、显示比例、旋转与翻转矩阵。由可见窗口和图片边界反推左上右下裁剪比例，要求与 10%、10%、25%、5% 分别相符，容差 0.001。 |

## 修复与实测

[修复前逐对象记录](before/geometry.csv) · [修复后逐对象记录](after/geometry.csv)。每个对象在每端每个宽度算一条，含多个异常标记仍只算一次。

| 异常记录 | 320 px | 390 px | 768 px | 合计 |
|---|---:|---:|---:|---:|
| docx-js 修复前 | 2 | 3 | 3 | 8 |
| Go + wazero 修复前 | 11 | 11 | 4 | 26 |
| 两端修复后 | 0 | 0 | 0 | 0 / 306 |

| 对象 | 修复与提交 | 同屏宽截图 |
|---|---|---|
| Go 2、15–20 | 窄表格内图片变形、旋转后跨列。Lua 用比例容器预留旋转后空间，裁剪窗口随可用宽度缩放。04ade2d | [前](before/go15.png) · [后](after/go15.png) |
| Go 8、9 | 衬于文字下方和浮于文字上方的图片与正文相交。普通阅读版在原锚段内为图片留出空间。965246e | [前](before/go8.png) · [后](after/go8.png) |
| JS 10 | 两端对齐段落末尾的浮动框覆盖最后一行。让紧接文字的浮动框另起块。0502bfe | [前](before/js9.png) · [后](after/js9.png) |
| 两端 44 | 拱形艺术字文字框越过 SVG 上沿。扩大上方字形空间。JS 3ccb9c0、Lua b974fb4 | [JS 前](before/js43.png) · [后](after/js43.png) · [Go 前](before/go43.png) · [后](after/go43.png) |
| 两端 51 | VML 虚线箭头穿过正文。改为在锚段占位，保留箭头。JS 374240c、Go 965246e | [JS 前](before/js53.png) · [后](after/js53.png) · [Go 前](before/go53.png) · [后](after/go53.png) |

截图文件名使用零起始 DOM 索引。文本框 9 截图宽 390，其余宽 320，高 650。768 宽保留测量数据。[前](before/summary.json) 和 [后](after/summary.json) 均记录输入、引擎、EPUB 与校验器摘要，四份 EPUB 均通过 EPUBCheck 5.3.0，消息为空。规范检查未检出上述布局问题。回归通过 writers 45、SDK 30、rich objects 18、Lua 探针 20、独立审计单测 30 和 Go 测试。

## 复现与边界

从 xpandoc 根目录运行。需要本机未入库的同一 C08 样本、Node 25.1+、可解析的 Playwright 和 Chrome、Go、Python 3、Java、unzip 及锁定的 EPUBCheck。可用 EPUBCHECK_JAR 指定 jar。保持 Python 断言启用。使用新的输出目录，books 存放双端 EPUB、解包和校验结果，report 存放截图和对照结果。

```sh
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
bash docs/epub-audit/oracle/drawing.sh "$(mktemp -d)/C08"
```

本轮只验 C08 的正文和表格。文字比较忽略空白，未验证精确分行、字体与颜色逐像素一致。未覆盖真实多层 SmartArt、显式连接 ID 的重连、复杂自定义路径逐控制点比对、图片替代描述、其他阅读器及字号放大。多层树仅做提取算法测试，当前 SVG 检查对非同级列表会拒绝通过。未运行桌面 Word 截图对比。浮动对象按可回流阅读保留关联和顺序，排除纸页坐标与页眉页脚。
