# 表格最终属性与 532 段全文差异复核

[文档目录](../../README.md) · [审计目录](../README.md) · [历史全文检查](../integrity/README.md)

## 范围与开发方案

普通阅读 EPUB 不要求转换分页、纸页属性或页眉页脚等位置的独有声明。两端撤销将默认页眉页脚文本搬入正文的步骤。保留正文同文、脚注尾注、现有可选原书引证和水印功能。没有全局删除旧版分页 CSS 或所有与纸页有关的功能。C05 的“内部资料”既有正文引述又有独立水印，单列水印，不按重复段落报错。历史报告沿用当时口径。

1. [Word 提取](../oracle/word.py)和[网格计算](../oracle/table.py)直接读取 XML，按样式链、条件、表级直设、单元格样式、行例外及单元格直设逐层记录。网格按 gridBefore、gridSpan、纵向合并起止定位。续格保留物理行，渲染格记录 owner 和 rowspan。合并区内部不画分隔，末行贡献底边。每段列出候选、对边、选中来源和原因。
2. 参照 [Microsoft 对 tcBorders 的实现说明](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/7c791c5d-44c3-4fe8-abdd-8f136761bb93)，区分外侧、insideH、insideV、nil、none。零间距时按线型编号乘八分之一磅宽度，点线和虚线权重固定为 1，同权优先比较线型。例中 32 单线胜 8 双线，12 双线胜 24 单线，18 单线与 6 双线同权选单线。非零表间距在原稿层保留分侧信息。
3. [浏览器取值](../oracle/grid-capture.cjs)按 spine 顺序读取实际 XHTML，Chrome 390 × 620，禁用页面脚本和外网。按表、行、逻辑列及跨度核对，排除空占位格。共享边每段只查一次，RTL 交换左右。C16 原先疑似少两条右边线，查明是物理边与逻辑列方向相反。
4. [全文归类](../oracle/structure.py)重建可读字符流，先断言与原比较器完全一致，再按 b0、b1 半开区间提取全部节点路径和输出。a0、a1 为 Word 规范化文本偏移。混合片段保留多种来源。未知路径或非索引替换会报错。[回归入口](../oracle/grid_verify.py)同时校验固定语料台账和原生公式数量。

## 修复记录和证据

| 问题 | 处理及实测 |
|---|---|
| Go 漏掉 CAP-07 数学变量 | 仅改命名空间别名即可复现差别。在临时输入按 OMML URI 规范化前缀，保留普通文本。修复后两端都输出一个 mi 元素 x。[7 个原生公式样本](math.csv)各端均为 24 个。 |
| REG-15 页眉 | 两端移除 HeaderSecret 补入，BodyVisibleReg15 保留一次。历史可见性基线仅此两项及 CAP-07 Go 变化。 |
| Go 条件样式 | Lua 按几何补首末行列标志。WASM 样式协议未提供条件 tcMar，Go 在临时 DOCX 补齐缺少的边距，保留直接零值。Grid 首行上内边距从 0 恢复为 12pt，首格 CCFFDD，直设次格 FFDDCC。 |
| 纵向合并 | JS 把末续格底线传给起格。Gamma 跨两行，底边恢复 2pt 绿色，续格不另输出。 |
| 边框冲突 | JS 在 CSS 注册之前处理完整重合边，Lua 按权重仲裁。Lua 修复空外边回退到 insideH/V。JS 阻止通用阅读 CSS 补框，C03 和 C07 分别消除 49 和 1 段多余灰线。 |

[修复前哈希及规范检查](before.json) · [修复后](after.json) · [12 张截图](screens/) · [实际 XHTML、计算样式及文字边界](screens/views.json) · [专项样本生成器](../oracle/grid_sample.py)

专项截图同一 Chrome 390 × 350，逐格检查文字左右界、顺序、颜色、内边距、合并和外沿。JS 与 Go 表宽和标题仍有差别。表格没有交互控件，沿用 C10 双端各两次真实索引点击。无其他阅读器或平台验收。

| JS 修复前 | JS 修复后 | Go 修复前 | Go 修复后 |
|---|---|---|---|
| ![](screens/before-Grid-js.png) | ![](screens/after-Grid-js.png) | ![](screens/before-Grid-go.png) | ![](screens/after-Grid-go.png) |

## 检查结果

[264 本 EPUB 哈希](integrity-books.csv) · [正文和差异锁定值](reviewed.csv) · [逐格对照](cells.csv) · [逐边对照](edges.csv)

- 132 份 DOCX 双端重新生成，EPUBCheck 5.3.0 全部无消息。另有专项 3 份双端前后各 6 本，包含重复样本，单列。CGO_ENABLED=0，WASM SHA-256 为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351。
- C01 至 C17 共 33 张表，519 个物理格，3 个续格，516 个呈现格。两端共 1032 条，对照跨度、明确 dxa 内边距、明确 RGB 底纹、25% 混色、水平条纹背景及前景渐变，未见不符。各端 1327 段边界中 1274 段查到对应线型和适用的 RGB，53 段无边。逐边记录是相邻两侧 computed style 的联合检查，不证明最终像素宽度、同色线亮度优先级或所有冲突的绘制顺序。
- Python 21 项、Lua 20 项、JS 读取 14 项、样式 12 项、写出 42 项、SDK 30 项及 Go 测试通过。网站已同步、类型检查、测试和构建通过，未发布。此前 89 项、592 项门禁通过，15200 项扩展结果仍有 59 项保留测量差异、15 项结构替代。

### 全文分类

[原 532 段逐项记录](ledger532.csv) · [修复后逐项记录](current.csv)

| XHTML 归属 | 原 | 现 |
|---|---:|---:|
| 纯 MathML | 180 | 181 |
| 编号和列表 | 142 | 142 |
| 纯自动章节标题 | 118 | 119 |
| 标题加公式、标题加编号 | 5 | 5 |
| 索引链接含标点 | 18 | 18 |
| 图表及 SmartArt | 16 | 16 |
| 公式失败提示、预览 | 23 | 23 |
| 合并字符括号及 EQ 域 | 20 | 20 |
| 表单结果 | 6 | 6 |
| 水印 | 2 | 2 |
| 页眉、标题加页眉 | 2 | 0 |
| 合计 | 532 | 532 |

CAP-07 Go 新增公式段，REG-15 JS 减少页眉段，REG-15 Go 混合段变为纯标题。12 段替换都位于 C10 索引，其余 520 段为输出增加的字符串，无独立删除段。Go 124 个片段包含自动章节标题，属于书名在正文开头再现，可能与扉页重复，保留其章节导航语义。未发现其余可确认的普通正文遗漏、异常复制或错位。失败提示和 SVG 预览不算结构化公式成功。节点归属不能证明公式运算关系、图表所有数值和列表重启均正确，也不能排除两端同时漏掉提取器尚未覆盖的对象。

## 复跑

在项目根按[环境说明](../../docx-epub-testing.md)完成构建，使用新的本地结果目录运行以下命令。历史 532 段需使用上轮保留的 EPUB 和对应 integrity 目录重建。

```sh
o=docs/epub-audit/oracle
bash "$o/run.sh" "$OUT"
python3 -B "$o/structure.py" "$OLD" "$OUT/old.csv"
python3 -B "$o/grid_sample.py" "$OUT/Grid.docx"
python3 docs/epub-audit/check.py "$OUT/after" "$OUT/Grid.docx" tests/fixtures/{REG-15,CAP-07}/*.docx
# before 使用同一输入的旧版产物。仅对受控样本解包。
for f in "$OUT"/{before,after}/*.epub; do unzip -oq "$f" -d "${f%.epub}"; done
mkdir -p "$OUT/screens"
node "$o/grid-view.cjs" "$OUT" "$OUT/screens"
```

后续优先补同型同权异色裁决、跨格分段异色绘制、非零单元格间距实测、复杂条件带及角格边距、逻辑 start/end、主题色与双向非对称边距。Go 预处理仅覆盖常规样式路径、直接行格、整表和首末行列条件。存在冲突的 m 前缀绑定时跳过改写。以上边界未计为通过。
