# docx-js 与 pandoc.wasm + Lua 转换结果自动化测试体系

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

原 262 本规范检查之后自动执行 [integrity.sh](epub-audit/oracle/integrity.sh)，生成并检查 2 本专项 EPUB。总数 264 本。全文对照与旧 592 条定位检查分别保留。

[内容定位与空白修复](epub-audit/location/README.md) · [592 条逐项台账](epub-audit/location/ledger592.csv) · [最新三方属性明细](epub-audit/location/expanded.csv)

[表格继承与开关计算](epub-audit/inheritance/README.md) · [89 条逐项复核](epub-audit/inheritance/ledger.csv) · [继承审计明细](epub-audit/inheritance/comparison.csv)

[段落与表格对齐修复、粗体开关追踪](epub-audit/alignment/README.md) · [上一轮三方属性明细](epub-audit/alignment/comparison.csv)

[文档目录](README.md) · [三方结果及修复](epub-audit/three-way/README.md) · [18 模块与双引擎历史基线](epub-audit/README.md)

## 从项目根目录复现

使用本地完整工作区，包含 docx-js 和 sites-docx 两个独立仓库、probe 的 16 份 C 系列样本、5 份站点旧公式样本、tests/fixtures 下 109 份回归样本。probe 是本机未跟踪的样本，单独克隆主仓库不会自动取得。需要已安装工作区依赖、Python 3.10+、Node 25.1+、Chrome、Playwright、Go、JDK 和已锁定的 EPUBCheck 5.3.0。仅在可信测试文档上运行，输出含原稿文字和媒体，勿发布含私人文档的证据目录。

~~~bash
export CGO_ENABLED=0
export EPUBCHECK_JAR="$HOME/.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar"
# 若 Playwright 未在工作区内安装，NODE_PATH 指向含 playwright 的 node_modules
node -e "require('playwright')"
(cd docx-js && npm run build)
(cd docs/go-wazero/standalone && bash build.sh && go test . && go vet ./... && python3 attachments_test.py)
node tests/unit/run-lua-probes.mjs
out="docs/go-wazero/standalone/evidence/local/audit-$(date +%Y%m%d-%H%M%S)"
bash docs/epub-audit/oracle/run.sh "$out"
~~~

[run.sh](epub-audit/oracle/run.sh) 拒绝重用目标目录。先验证独立提取器，生成最小合成 DOCX，用当前两个 CLI 重新生成 44 本 EPUB 并逐本执行 JAR，再对其中 34 本做原稿对照。最后用独立 JVM 报告批量检查余下 218 本。[verify.py](epub-audit/oracle/verify.py) 核对报告、当前 Go 哈希和 262 本基线数量。变更样本清单时同步审查哈希和数量。命令失败时保留已有证据。不要以原生 Pandoc 代替 WASM。修改 Lua 后需重建 Go 二进制，网站同步与验收单独进行。

本轮在两个新目录分别执行分步检查和完整脚本。两次 final/audit/comparison.csv 逐字节一致。完整重放位于本机 docs/go-wazero/standalone/evidence/local/epubcheck/tri/replay。已提交的 [检查清单](epub-audit/three-way/checks.csv) 对应分步执行的最终产物。不同执行的 EPUB 包可能包含不同的时间或标识，应分别保存哈希。

## 查看来源及定位差异

~~~bash
python3 -B docs/epub-audit/oracle/word.py probe/C03-样式.docx > "$out/C03-source.json"
python3 -B docs/epub-audit/oracle/compare.py "$out/final" "$out/Cascade.docx" probe/C??-*.docx
~~~

- final/audit/*.word.json 记录 source ID、原文、effective、trace、表格、图片裁剪、注释及控件。p3/r1 表示正文 XML 第三个段落内的第一个运行。trace 同时保留被覆盖的旧值。若某个源 ID 在不同文件版本中发生偏移，先核对 DOCX 哈希。
- final/audit/comparison.csv 用 doc、source、property 联合定位。word 是比较用的期望值，js 和 go 是实际观测，wordTrace 为原稿逐层来源。jsMatch 与 goMatch 分别为 = 匹配、! 差异、? 无法确定。差异是调查入口，不自动判定哪个程序错误。
- sz 的 trace 为原稿磅值，word 列为按 16px 阅读根字号折算的期望磅值。以普通正文字符加权选出最常用字号，同票取小，排除表格、隐藏及大纲标题。期望值为原始 pt × 12 / 基准 pt。观测值为计算 px × 0.75，差值小于 0.05pt 时归并。此规则限默认相对字号配置。ASCII 和中文字体只比较首选 CSS 名称，未测字形真实字体。
- 比较同时记录正文可见性、标题层次、颜色、粗斜体、段落对齐、表格行与跨度、重复表头、注释目标、控件值和非零裁剪。图片计算四边与容器的距离除以图片实际宽高，保留三位小数。注释检查原稿文字、引用顺序和目标内回跳。hidden 的可见性判定不等同于隐私扫描。
- 自动失败条件涵盖转换或规范检查失败、Cascade 差异、表格数与行数及合并跨度、显式表头、控件值、注释、裁剪，以及 C03/C04/C10 字号差异和 C03 指定锚点缺失。其他观测进入报告。返回 0 只代表这些断言成立。
- 若需复查早期 18 模块结构、列表和图表断言，见[前一轮复现说明](epub-audit/README.md)。该组脚本还需历史基线，未并入新脚本。不要用旧报告替代对当前新样本的验证。

## 修复流程

保留故障输入与旧版本两套实际 EPUB。先为具体源 ID 补充独立预期，确认旧版本触发失败。再修复责任层，重新编译、转换、解包，在同一阅读环境复测边界和交互，并保存前后截图和未执行项。每项独立提交。原稿基准也可能错，遇到两个引擎同时不匹配时先检查修订、重复节、网格占位及可回流策略。
