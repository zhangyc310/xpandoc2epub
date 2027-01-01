# 04 书签、交叉引用与章节导航

[逐项结果](navigation.csv) · [基线](before/summary.json) · [复跑](after/summary.json) · [解包及截图哈希比较](comparison.json) · [入口](../oracle/navigation.sh)

本轮在两个探针中核对 39 条源引用或目录项。每端 36 条内链、3 条外链，合计 78 项通过，失败 0。没有复现需要改转换器的错误。before 和 after 是相同转换器的两次独立生成，分别代表基线和复测。未修改网站、滤镜或运行时。

| 来源 | 每端检查 | 实测 |
|---|---|---|
| C10 | 6 条正文目录、7 条 REF/PAGEREF、3 条外链、2 条内部超链接、8 个索引落点、6 个导航标题 | 32 项。目录最深三级，两个“表格”索引分别到段 42 和 116。正文页码引证保留 1、2、2 |
| Nav | 公式编号、图目录、表目录、返回首章、3 个导航标题 | 7 项。两个同名一级标题分别落在甲章和乙章，二级标题属于乙章，4 个跨段范围均保留首尾文字 |

每轮 4 本均通过 EPUBCheck 5.3.0，报告无消息。两轮合计 8 本。每轮 [Chrome 点击记录](after/clicks.json) 有 96 次，包括 72 个原始内链、22 个额外布局组合及 2 个转义片段副本。另复用 [index-links.cjs](../oracle/index-links.cjs) 重查 [4 次索引点击](after/links.json)，不重复计数。外链只比较关系中的 URI，浏览器拦截 HTTP(S)。

每轮 [注入记录](after/negative.json) 中，改指同章另一有效对象、重复 ID、缺失片段各检出 2/2。共检出 6、漏检 0，2 个正常对照误报 0。故障仅改解包副本，随后恢复。浏览器另将两个片段按 UTF-8 百分号编码再点击，含中文“公式乙”。

## 样本和构建

- 仓库 probe/C10-域与引用.docx 为既有探针，包内 Application 为 Microsoft Office Word，AppVersion 为 16.0000。未在本轮用 Word 重存，制作过程未知，不计真实用户稿。SHA-256 为 `be1322d6b00b417f469e458ee20f2b1909ff076f15b17148a2225f810ce258de`。
- Nav.docx 由 [生成器](../oracle/navigation_sample.py) 直接写 OOXML，固定 ZIP 时间，未经过 Word。图表目录为 TOC 缓存，式 7 为文字编号。SHA-256 为 `bae139825252ff6562d65b449979f2a2760e49bddf5acbc2b67e2604ad4261a9`。
- xpandoc `858beaea8c884e047c32420188eb7d954549522a`，docx-js `fd06848b302d99c51cfa7db39d215ae398f0ef0c`，sites-docx `ade20863b7dacec04cc75ee0ef70d95932d9a853`。本机 Node 25.1.0、Go 1.25.0 darwin/arm64、Python 3.14.3、Chrome 159.0.8154.113。[完整 manifest 和 WASM 哈希](engine.sha256)，Go 单文件、JAR、输入及各 EPUB 哈希见两轮 summary。单文件由 standalone/build.sh 以 CGO_ENABLED=0 构建，未使用系统 Pandoc。

## 开发方案与证据

1. [独立提取器](../oracle/navigation.py) 读取 document.xml 与关系。段号从 0 起，含表格内段落。按书签名、域缓存、标题样式、索引词与同词出现次序建立预期。对两个已知探针按正文顺序配对，C10 索引缓存范围限定为段 129–135。先检查标签及目标上下文，避免两端共同遗漏被当成通过。
2. 从 container.xml 定位 OPF，按 [spine](after/spine.json) 打开各章和 nav，解析相对 URI、片段及 ID 唯一性。核对目录列表嵌套深度、同名标题后文、跨段首尾与目标所在段。逐条见 [基线映射](before/jobs.json) 和 [复测映射](after/jobs.json)。两端书签重命名不同，例如公式乙对应 JS 的 bm-2 和 Go 的公式乙。
3. [阅读测试](../oracle/navigation-view.cjs) 在 Chrome 打开解包 XHTML，关闭页面脚本，点击真实锚点，记录 scrollY、目标 y、文字范围左右边界、可见行中心遮挡及文字矩形相交。基础视口 390 × 620。公式落点另测宽 320、390、768 和根字号 100%、125%、150%、200% 全组合，实测 16、20、24、32 px。两轮 24 对截图哈希一致。窄屏大字可对照 [JS 基线](before/Nav-js-320-200.png)、[JS 复测](after/Nav-js-320-200.png)、[Go 基线](before/Nav-go-320-200.png)、[Go 复测](after/Nav-go-320-200.png)。
4. [汇总程序](../oracle/navigation_report.py) 比较两次生成的 XHTML、样式和截图，核验点击及负例。Go 的 OPF 与 NCX 存在生成时间和 UUID 差异。原始包、解包目录及逐本 JAR 日志留在运行目录。

## 边界

- 允许差异包括目录纸页码省略、索引用可跳转序号、Go 增加文档标题入口。新增标题入口及 landmarks 不计入 39 项。
- 源稿缺失的引用目标为 0。缺少真实用户稿和结构化公式自动编号目录样本。既有探针生成历史未知。
- 未执行 Word 保存、商业阅读器、在线外链访问及全书每个段落的多尺寸视觉检查。中心点与矩形测量不能排除所有局部遮挡。网站发布、纸页还原、无障碍专题及域刷新不适用。

## 复测

在 xpandoc 根目录使用能解析 Playwright 的 Node、Chrome、Go 和已安装的锁定 EPUBCheck，传入尚不存在的目录。

```bash
export PATH="$HOME/.nvm/versions/node/v25.1.0/bin:/opt/homebrew/bin:$PATH"
bash docs/epub-audit/oracle/navigation.sh "$(mktemp -d)/navigation"
```

结果位于输出目录的 report/。脚本重建两个 CLI，执行两轮相同输入并保留各自证据，不自动修改本目录。
