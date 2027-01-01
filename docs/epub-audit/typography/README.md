# 07 东亚排版与复杂文字方向

[修复前 52 项](before/typography.csv) · [修复后 53 项](after/typography.csv) · [故障注入](after/negative.csv) · [解包差异](changes.diff) · [截图索引](screens.csv) · [来源与开发方案](plan.md)

本机 arm64，启动主库 4038841、docx-js 86b2955、网站 a9dd363。A/B 仅更改 JS 样式处理、国际化和独立 Go 打包层。网站没有引用此处的 docx-js 构建产物，本轮没有改共享 Lua、WASM 或网站，也没有发布。

## 结果

三份同输入基线 49 项通过、3 项失败。复测原 52 项通过，另增 Vertical 直立竖排 1 项通过，无剩余已测失败。逐项以两个引擎及该项所有设置均符合为准。Type 占 38 项，C14 占 11 项，C16 占 3 项。每个版本 Type 有 24 张全页截图，C14/C16 各 2 张首屏截图。Vertical 仅后测 24 张。截图索引的 changed 只表明 PNG 字节不同。

|位置|首次错误与提交|可复核结果|
|---|---|---|
|Type p4|JS 分脚本时把括号数字另分为一个方向隔离区。4bd7f91 将显式 RTL 运行整体交给复杂文字槽|[原截图](before/Type-js/320-200.png) · [复测](after/Type-js/320-200.png)。逻辑串不变，括号数字回到希伯来文左侧，数字内部仍按从左到右排列|
|Type p1 [3,10)|JS 国际化处理按推测的文档语言移除了同值语言，实际 XHTML 根为 zh-CN。06cc36b 保留带文字的显式标注|Book 42 从继承 zh-CN 恢复为 en-US。Go 根为 en-US，继承有效|
|Type p6|Go 单文件打包的基础段落 CSS 没有长词应急折行。e1131d6 加入 overflow-wrap，保留原始字符|[原截图](before/Type-go/320-200.png) · [复测](after/Type-go/320-200.png)。320 px、100% 时右缘从 805.06 到 306.91 px，12 组不再越界|
|Vertical p1|补测 tbRlV 直立字形，区别于 Type p7 的 tbRl 顺时针旋转|[JS](after/vertical/Vertical-js/320-200.png) · [Go](after/vertical/Vertical-go/320-200.png)|

EPUBCheck 5.3.0 正式基线 6/6，修复后 8/8，零警告、零错误。见 [基线汇总](before/summary.json)（Type、C14），另两本见 [C16 JS](before/C16-国际化-js.txt) 和 [C16 Go](before/C16-国际化-go.txt)，以及 [复测](after/summary.json) 和 [补测](after/vertical/summary.json)。原始 EPUB、逐本报告、解包文件与 range.json 在对应目录。重复运行的一键入口又检查 8 本，CSV 逐字节相同，未重复计数。JS 相关测试 47/47，Go standalone 测试通过。

## 复测

在完整本地工作区根目录运行，输出目录必须不存在。依赖 Python 3、Node、Go、Java、锁定 JAR、可解析的 Playwright 和本机 Chrome。Go 运行阶段无需 Node 或 Chrome。

~~~bash
bash docs/epub-audit/oracle/typography.sh "/tmp/typography-$(date +%Y%m%d-%H%M%S)"
~~~

[入口](../oracle/typography.sh) 重建本机两端，核对内嵌资源字节，调用 check.py 核验清单内 WASM SHA-256 及 JAR，然后采集并判定。当前检出只能复现修复后结果。复查旧结果可在证据副本上运行 python3 docs/epub-audit/oracle/type_report.py 副本目录 --baseline。

## 验收边界

- 允许差异包括断行位置、表格所在横向位置及字体回退。Chrome 平台字体记录见 Type 各自 range.json 的 fonts。首段 JS 使用 Arial、PingFang SC，Go 还使用 Songti SC。语言和方向另行判定。
- 源稿缺失为真实用户稿和本轮 Word 另存稿。未知项包括旧探针的准确制作版本、无直接声明区间的完整继承链及其他阅读器的字形行为。
- 未执行其他平台、实体设备、全量书库、所有标点组合及逐像素遮挡检测。C14 仅验原生 ruby，C16 仅验 p4、p5、p7 顺序与段方向，未把其余段落算作通过。
- 这些目标段落没有需点击的交互。纸张分页、无障碍和页眉页脚专项不适用。
