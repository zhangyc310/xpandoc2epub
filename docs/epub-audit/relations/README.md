# 三层组织图、显式连接与阅读放大

## 原稿和开发方案

在 macOS Microsoft Word 16.118 中插入组织结构图，程序调整数据节点与父子关系，借用 C08 的画布结构写入测试节点及显式端口。再由 Word 打开、重新生成显示缓存并另存，清除包属性中的作者等字段。两份文件均为专门构造并经 Word 保存的测试稿。

- [graph.docx](graph.docx) 包含总部、助理、研发、运营、测试。助理是 asst，测试隶属研发。另有申请分到校验和复核、再汇入归档的四节点画布。
- [loop.docx](loop.docx) 复用同一组织树，画布扩展为七节点八条边。校验和复核进入汇总，再分为修订和签发。修订返回校验，签发通向归档。[JS 回路截图](feedback/loop/js200-1.png) · [Go 回路截图](feedback/loop/go200-1.png)

[独立检查器](../oracle/relation_audit.py) 通过 parOf、srcOrd 计算层级和同级顺序，用 presOf 与 parTransId 关联节点和自定义连接路径。按原稿边界核对端点，允许非中心接入。画布按 stCxn、endCxn 的 ID、idx 计算矩形端口，与变换后的连线和 SVG 箭头双向核对。按 12700 EMU 每点换算，路径点容差 0.02。检查文字、位置、尺寸、方向、节点数量及每条路径的唯一匹配。输出 SVG 的层级由可见连接和节点位置推断，未要求保留 Word 编辑 ID。[基础原稿模型](after/source.json) · [回路模型](feedback/source.json)

## 修复记录

| 缺陷 | 定位与改动 | 提交 |
|---|---|---|
| 两端各 4 条组织图连线变成矩形 | 保留 custGeom，路径未声明宽高时采用形状局部 EMU 范围 | JS c769dd8，Lua 4ac713d |
| Go 漏掉整张流程图 | 对临时输入中单一且支持的 wpc Choice 选择 DrawingML，保留未知兼容分支。展开画布后恢复 4 节点和 4 条箭头 | 0d4f4d1 |
| 组织图标签上沿越界 | 根据节点高度及段落数限制字号，留出字形上升空间 | JS bd18d92，Lua 012b0c8 |

[JS 修复前](before/graph/js100.png) · [JS 修复后](after/graph/js100.png) · [Go 修复前](before/graph/go100.png) · [Go 修复后](after/graph/go100.png)

## 实测结果

| 范围 | 节点和边异常 | 渲染异常 |
|---|---:|---:|
| graph 和 C08 修复前 | [16 / 34](before/relations.csv) | [36 / 1272](before/zoom.csv) |
| graph 和 C08 修复后 | [0 / 34](after/relations.csv) | [0 / 1272](after/zoom.csv) |
| loop 修复后追加 | [0 / 48](feedback/relations.csv) | [0 / 48](feedback/zoom.csv) |

关系行仅统计新样本，按每端每次出现计算。两份文件的组织图相同。渲染按对象、引擎、屏宽、字号计数，原有 C08 贡献 51 个对象。修复前两端组织图文字越界共 24 条，Go 画布缺失 12 条。两端对两份新文件各做 6 项故障注入，覆盖路径、方向、文字、端口、节点互换、整图缺失，24 项均检出。

[Chrome 测量](../oracle/drawing-view.cjs) 在 320、390、768 px 下将正文和文本框的计算字号设为 100%、125%、150%、200%。检查正文、容器、文本框内 1458 个文字片段的边界和相交情况，以及 SVG 文字与节点边界。Go 在 150% 时出现 6 条多边形环绕外框相交，逐像素检查交叠区全透明，结果在 CSV 的 note 栏单列。[原始测量](after/C08/boxes.json) · [JS 200%](after/C08/js200.png) · [Go 200%](after/C08/go200.png)

固定 SVG 图中文字随图缩放。[移动视口测试](../oracle/relation-magnify.cjs) 在 Chrome 中分别放大整个视口到 125%、150%、200%，模拟触摸平移并检查每个标签能否完整进入可视区域。[基础图 162 次](after/magnify.csv) 和 [回路图 216 次](feedback/magnify.csv) 全部可达。screenHeight 为布局高度乘实际视口倍率。截图文件名中的倍率表示正文字号。未单独放大 SVG 字号。

EPUBCheck 5.3.0 检查修复后的 6 本书均无消息。输入、WASM、Go、JAR 和 EPUB 完整摘要见[基线](before/summary.json)、[复测](after/summary.json)、[追加样本](feedback/summary.json)。Go 单测、Lua 20、JS rich objects 20、writers 45、SDK 30、独立单测 30 均通过。网站同步 27a0dd2，资源、类型检查、测试和构建通过，未部署。Go 的画布预处理仅在 standalone 中验证。

## 复测

从 xpandoc 目录运行。需要本机 probe/C08 原稿、Node 25.1+、可解析的 Playwright、Chrome、Python 3 和 Pillow、Java、EPUBCheck、Go 及 unzip。PYTHON 可指定解释器，保持断言开启。

```sh
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
bash docs/epub-audit/oracle/relations.sh "$(mktemp -d)/books"
```

本轮仅覆盖有显示缓存的三层组织图、矩形节点直线显式端口与 C08 既有对象。回路图只有修复后记录。未验证同名节点、多重嵌套画布、无缓存布局重算、复杂曲线端口、其他阅读器及桌面 Word 逐像素一致性。
