# 样本来源与开发方案

[完整哈希](hashes.txt) · [生成器](../oracle/type_sample.py) · [原稿与解包](../oracle/type_source.py) · [阅读测量](../oracle/type_view.cjs) · [判定](../oracle/type_report.py)

1. 保存当前构建、书和检测记录。Type.docx 与 Vertical.docx 为 Python 3.10.4 生成的 v1 固定时间戳 OOXML，复用 sample.py 的最小包和样式，不经过 Word。Vertical 仅提取表格并改为 tbRlV。另用工作区 probe/C14-中文特殊排版.docx、probe/C16-国际化.docx，两份旧测试稿的 app.xml 均声明 Microsoft Office Word 16.0000。没有操作用户文档。
2. 沿包关系读取主部件，以 XML 段号、直接运行、半开字符区间和上下文定位。每个运行保留属性字典，注音从基字和 rt 分路读取，音读不占正文偏移。见 [Type](after/Type.json)、[Vertical](after/vertical/Vertical.json)、[C14](after/C14.json)、[C16](after/C16.json)。针对这些固定样本读取直接子运行，未把嵌套域、缺失属性推算为默认值。
3. 从 OPF spine 定位这四份单章书的 ch001.xhtml。按段、表格单元格、注音序号与字串对照。Chrome 159.0.8154.113 本地打开原样式，禁网络。主矩阵宽 320、390、768 px，根字号 16、20、24、32 px。Range 按 DOM 逻辑顺序保存字符、左上右下、有效语言、方向、unicode-bidi、writing-mode。用坐标单独检查视觉顺序、段间边界、标点禁则及注音相对位置。样本测试字符均在 BMP。表内给出第一组观测及全组通过数。
4. 分别检查样式拆分、语言处理与打包 CSS，在三个独立提交加入回归。用相同输入重跑，核查逐字坐标和截图，区分语言标签错误与本机字体替换。仅对临时重载的 DOM 副本强制 LTR、替换第一条 rt、将 U+00A0 换成普通空格。每端各 3 次，使用正例的对应断言，另取 768 px、100% 正常结果作阴性对照。合计检出 6/6、漏检 0、对照误报 0。没有改写书或原稿。
