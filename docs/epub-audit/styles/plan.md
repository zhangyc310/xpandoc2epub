# 开发方案、输入与证据索引

1. 保存原始转换和 EPUBCheck JSON 汇总。从 [word.py](../oracle/word.py)、[properties.py](../oracle/properties.py) 和 [继承台账](../inheritance/ledger.csv) 建立独立预期。运行 [样本生成器 v1](../oracle/style_sample.py) 的普通和 --default-on 两种模式。
2. 先查 ZIP 部件和关系，再查 styles.xml 的 docDefaults、表格条件、段落和字符 basedOn，以及 document.xml 的直接声明。段落左边线保留 val、八分之一磅宽度和颜色，底纹取 fill。编号按 numId → abstractNumId → ilvl 查找，pPr 作用于段落，rPr 颜色只核对标记。此入口针对固定的关系路径和单级编号。
3. 每层父到子最后声明胜出。按已有继承基准，粗斜体以 D 为默认，声明 L 令状态变为当前值 XOR L XOR D，缺省不改变，直接格式绝对覆盖。异常链截断保留诊断。主题 majorAscii 从字体方案解析，accent1 从主题 RGB 解析，故意让缓存 FF0000 与有效 156082 不同。
4. [比较器](../oracle/compare.py) 从 container、OPF、spine 解包。C03 按现有锚点核对。通用文本匹配对两本重复串有 24 个双端不能同时唯一定位的段落，不以此判为通过。[专用测量](../oracle/style_view.cjs) 限有已知结构的正文 ch001，检查 12 个 Echo 的顺序、表内第 10、11 段和列表第 12 段及标记。相同内容在相同上下文互换且样式完全相同时无法区分。用 ancestors 中的类名查对应目录下的 XHTML 和 CSS，计入祖先装饰线。解包规则用 diff -qr 逐文件比较。[报告](../oracle/style_report.py) 的 evidence 中 {js,go} 分别替换为引擎名。
5. 字号原始 pt × 12 / 最常用正文 pt，与 CSS px × 0.75 对照，容差 0.05pt。两份合成稿正文基准均为 12pt。缩进以 twip 比较，px × 15。自动行距为 line / 240，JS 乘 1.15 并取两位，Go 保持原比例。左边线按 CSS px 比较，取整容差小于 1 px。正式属性计数取 390 px、100%，其他档检查布局。故障表 index 为零基数组下标。

## 样本与基线

|输入|来源|SHA-256|
|---|---|---|
|C03-样式.docx|本机 probe 既有测试稿，未核验创建者及保存软件|3842a2a2e933a73e7df7829b17c54a19f9250a948e8f66b2351a575f4d6a0079|
|Echo.docx|程序生成 OOXML，复用 C03 主题，将 major Latin 替换为 Georgia|ae2eeb7cadbb1af5beabb674a5f23091a5e46a25e05eedecbe1ea37389c19ea6|
|DefaultOn.docx|同一生成器，仅新增文档默认粗体|9642a2821463b73e67f1fba8c11f74099d438bcefb46b3d9c03ad3432faddf55|

主仓库 debf5c4e、docx-js b580fd38、网站 ade20863 起步。[C03](pre/summary.json) 与 [Echo](before/summary.json) 在任何修复前生成。[DefaultOn](defaultBefore/summary.json) 为后加的 JS 回归，基线使用已修复 Lua 的 c6234ab 和尚未修改的 JS。各自与最终输入逐字节相同。中间检查按 [下划线](u-check.json)、[条件](table-check.json)、[编号](after-check.json)、[JS 默认值](final-check.json)、[重复线防护前](replay-check.json)、[最终](summary.json) 留存。每轮正常生成的书都由 check.py 调用完整 EPUBCheck，结果均为退出 0、零消息。只在本机 tmp/style06 保留原始包和日志。

macOS arm64，Go 1.25.0，Node 25.1.0，Python 3.14.3，Chrome 159.0.8154.113。使用原生 docx-js CLI 和 CGO_ENABLED=0 Go 单文件程序，构建和审计使用 Node，Go 转换不依赖外部 Node 或浏览器。未改 WASM、goja、Lua 执行预算或安全设置。[完整文件哈希](engine.sha256) 中 manifest 自身与 WASM 是两个不同哈希，manifest 内 sha256 与 WASM 一致。网站同步脚本逐文件检查锁定源码，分片重组、资源、许可证与来源包由构建验证。原生 Pandoc 未参与。
