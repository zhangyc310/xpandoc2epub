# 08 复杂表格与跨屏阅读

[审计目录](../README.md) · [开发方案与来源](plan.md) · [逐格实测](cells.csv) · [边框分段](after/grid/edges.csv) · [代码对照](changes.diff) · [截图差分](screens.csv) · [故障注入](after/injections.json)

## 结果

两份程序合成稿，每轮各转 JS 和 Go 两本。三个阶段共 12 本，EPUBCheck 5.3.0 全部退出 0 且 messages 为空。逐书输入、输出、Go 二进制和 WASM 哈希见各轮 summary。[一键重放](replay.json) 另生成 4 本，全部通过，逐格 CSV 与存档一致。Writer 47 项、网格 2 项、Go test 和 vet 均通过。JS 日志移除本机根路径。解包的 OPF 保持原字节，包括生成器的行末空白。

| 阶段 | EPUBCheck | 逐格样式 | 正确边段 | 无溢出且可达的布局 |
|---|---:|---:|---:|---:|
| [基线](before/summary.json) | 4/4 | 112/112 | 163/294 | 24/48 |
| [双端局部滚动](scroll/summary.json) | 4/4 | 112/112 | 163/294 | 48/48 |
| [JS 去除无来源边框](after/summary.json) | 4/4 | 112/112 | 294/294 | 48/48 |

- 两端原先都把横排宽表直接放进章节。Chrome 在 320 px、200% 下整页多出 JS 1492 px、Go 1476 px。JS Writer 扩展已有竖排滚动容器，Go 单文件版在 EPUB AST 清理完子节点后包裹 Table。保留真实表、嵌套层次、表头及锚点。最终两端整页横向溢出均为 0，局部滚动 1484 px 后表右侧约为 312 px。
- JS 基础 CSS 在无来源时给 th、td 统一画灰线，Wide 多出 131 段。将默认边框设为 none，保留源样式覆盖。Grid 的首行条件底色、直设底色、16 px 顶内边距、蓝色双线冲突胜出和续格绿色底边均通过。显式边框 10 段、留空 284 段，均按双端计。
- [逐格表](cells.csv) 使用从 0 起算的表、行、逻辑列。共 56 个渲染原格和 2 个缺格位置，双端逐项匹配。数组依次记录正文、列跨、行跨、标签或 gap、图片摘要、分式、含嵌套表、上方相交表头。两处纵向续格记入起始格和 [Grid](after/Grid.word.json)、[Wide](after/Wide.word.json) 的 owner。第 5 行第 3 列是真空单元格，前一行开头和本行末尾为缺格。Pair 跨两组，对应 Group0、Group1、H01、H02，下一行续接后在 Stop 前终止。
- **未知**。Grid 只有 firstRow 条件外观，没有 tblHeader，Go 给 Alpha、Beta 推断了 th，JS 使用 td。该表首行语义未计入显式表头通过数。Wide 两行共 18 个显式表头均核对 thead、th、跨度和列关系。
- **故障注入**。临时解包副本交换 B03/B04、把 Pair 的 rowspan 从 2 改成 3、将合并区继承底边由绿改红。两端共 6/6 检出，漏检 0。两份原样位置对照无误报，颜色变异每端只报对应底边。结论仅限这些变体。
- **允许差异**。负表缩进收至零、两端表格宽度和换行不同、图片等比缩小。**失败**。基线与中间阶段见上表，最终强制断言失败 0。**源稿缺失**。未提供真实业务稿或 Word 保存稿。**未执行**。其他阅读器、触摸手势、跨平台、旧全量台账及网站验收。**不适用**。纸张分页、独有页眉页脚声明和无障碍专项。

## 浏览器证据

Chrome 159.0.8154.113，直接打开解包 XHTML，禁脚本和网络。宽 320、390、768 px，高 800 px，根字号 16、20、24、32 px。[基线矩形](before/view.json) · [中间阶段](scroll/view.json) · [最终矩形与命中](after/view.json)。每轮记录 48 组布局。最终 2832 个文字片段、图片和数学结构的端点探测均命中所属格。检测相邻格内容相交、越界、页面宽度和局部滚动。分式用 mfrac、mi、mn 的实际边界，排除为数学滚动预留的透明 padding。基线无局部容器时，尝试滚到右侧仍停在左侧。

| 320 px · 200% | 基线 | 修复后左端 | 中部 | 右端 |
|---|---|---|---|---|
| JS | [原图](before/Wide-js-320-200-left.png) | [首列](after/Wide-js-320-200-left.png) | [图与公式](after/Wide-js-320-200-media.png) | [末列](after/Wide-js-320-200-right.png) |
| Go | [原图](before/Wide-go-320-200-left.png) | [首列](after/Wide-go-320-200-left.png) | [图与公式](after/Wide-go-320-200-media.png) | [末列](after/Wide-go-320-200-right.png) |

另存 390 px · 100% 及 Grid 截图。像素变化用于定位，不单独判错。

## 一键复测

在 xpandoc 根目录使用 Node 25.1.0、Go 1.25.0、Python 3.10、Playwright、Chrome、Java 和 AGENTS.md 的 EPUBCheck JAR。传入尚不存在的输出目录，省略时自动创建。使用存档 DOCX，不覆盖历史。重建两端，运行 Writer、Go 和网格测试，转换、检查、解包、测量、注入故障并比对逐格表。

~~~bash
bash docs/epub-audit/oracle/tables.sh
# 仅重算历史截图与 XHTML/CSS 对照，需 Pillow
python3 -B docs/epub-audit/oracle/tables_diff.py docs/epub-audit/tables
~~~
