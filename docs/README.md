# xpandoc 转换与验证文档目录

[12 出版信息与资源完整性](epub-audit/publication/README.md) · 来源优先级、同名图片、封面与资源依赖图。

[11 字体、字形与符号完整性](epub-audit/fonts/README.md) · 扩展 I 区选字、嵌入许可、实际字体和空框对照。

[10 图片与高级图形变换](epub-audit/geometry/README.md) · 角标像素、同名节点、跨组端口与无缓存组织图。

[09 嵌入对象与旧式对象降级](epub-audit/embedded-objects/README.md) · OLE、工作簿、旧公式和预览错配复测。

[08 复杂表格与跨屏阅读](epub-audit/tables/README.md) · 逻辑列、合并、边框与双端滚动实测。

[07 东亚排版与复杂文字方向](epub-audit/typography/README.md) · 注音、双向隔离、竖排与逐字边界。

[06 样式继承与最终 CSS](epub-audit/styles/README.md) · 开关、条件表格、编号、主题与浏览器计算值。

[05 脚注、尾注与返回关系](epub-audit/notes/README.md) · 原稿引用图、双端编号、弹窗与回链复测。

[04 书签、交叉引用与章节导航](epub-audit/navigation/README.md) · 双端落点、目录层级、故障注入与截图复测。

[C08 混合组合、媒体关联、绘制顺序和凹形环绕](epub-audit/mixed/README.md) · Word 样本、实测证据与复测。

[C08 组合与画布子图、父子变换和同段多图环绕](epub-audit/composite/README.md) · Word 样本、四角测量与碰撞回归。

[C08 Word 浮动图、点击关系、文本框内图与正文环绕](epub-audit/floating/README.md) · 三阶段证据及故障注入。

[C08 超链接图片裁剪、旋转与翻转双引擎回归](epub-audit/linked-pictures/README.md) · 原稿、解包代码、截图与复测命令。

[Word 图片和 EPUB 无障碍审计](epub-audit/accessibility/README.md) · [修复对照](epub-audit/accessibility/changes.md) · [一键复测](epub-audit/accessibility/run.sh)

[三层组织图、显式连接与阅读放大](epub-audit/relations/README.md) · [逐节点与连接](epub-audit/relations/after/relations.csv) · [回路图](epub-audit/relations/feedback/relations.csv)

[Word SmartArt、绘图与锚点审计](epub-audit/drawings/README.md) · [102 条对象对照](epub-audit/drawings/after/objects.csv) · [306 条渲染检查](epub-audit/drawings/after/geometry.csv)

[Word 图表与嵌入 Excel 审计](epub-audit/charts/README.md) · [14 段逐项分析](epub-audit/charts/after/segments.csv) · [144 条 SVG 反算记录](epub-audit/charts/after/points.csv)

[公式视觉完整性检查与修复](epub-audit/math/visual/README.md) · [51 项实测](epub-audit/math/visual/after/display.csv) · [1,962 个组合](epub-audit/math/visual/after/results.csv) · [185 次双向滚动验证](epub-audit/math/visual/after/wheel.csv)

[MTEF 独立解码与分式、上下标修复](epub-audit/math/mtef/README.md) · [37 式三方对照](epub-audit/math/mtef/public.csv) · [51 项显示差异](epub-audit/math/mtef/display.csv) · [141 项复测](epub-audit/math/mtef/after.csv) · [最新 532 段](epub-audit/math/mtef/current.csv)

审计环境新增 Python 依赖 `olefile==0.47`。下方 133 项为第一轮记录。

[数学公式语义审计](epub-audit/math/README.md) · [133 项逐式对照](epub-audit/math/after.csv) · [修复记录](epub-audit/math/changes.csv) · [最新 532 段路径](epub-audit/math/current.csv)

[自动编号与列表语义审计](epub-audit/numbering/README.md) · [142 段台账](epub-audit/numbering/ledger142.csv) · [148 项核对](epub-audit/numbering/numbering.csv) · [重启探针](epub-audit/numbering/after.csv)

[表格最终属性与全文分类](epub-audit/grid/README.md) · [原 532 段](epub-audit/grid/ledger532.csv) · [当前逐段结果](epub-audit/grid/current.csv) · [当前 264 本](epub-audit/grid/integrity-books.csv)

[全文完整性和隐藏内容复核](epub-audit/integrity/README.md) · [264 本结果](epub-audit/integrity/integrity-books.csv) · [正文差异](epub-audit/integrity/final/gaps.csv)

[内容定位与空白修复](epub-audit/location/README.md) · [592 条逐项台账](epub-audit/location/ledger592.csv) · [最新三方属性明细](epub-audit/location/expanded.csv)

[表格继承与开关计算](epub-audit/inheritance/README.md) · [89 条逐项复核](epub-audit/inheritance/ledger.csv) · [继承审计明细](epub-audit/inheritance/comparison.csv)

[段落与表格对齐修复、粗体开关追踪](epub-audit/alignment/README.md) · [上一轮三方属性明细](epub-audit/alignment/comparison.csv)

- [自动化测试体系与一键复现](docx-epub-testing.md)
- [Word 原稿、docx-js、Go + wazero 逐属性和语义对照](epub-audit/three-way/README.md) · [来源链示例](epub-audit/three-way/Cascade.word.json) · [三方明细](epub-audit/three-way/comparison.csv)
- [18 个 Lua 模块及双引擎 EPUBCheck 历史审计](epub-audit/README.md)
- [Go 单文件增强及附件](go-wazero/standalone/extensions.md)
- [docx-js 开发目录](../docx-js/docs/README.md) · [原生过滤器](../docx-js/docs/filters/README.md)
