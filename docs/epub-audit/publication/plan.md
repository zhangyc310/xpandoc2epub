# 开发方案与可复核来源

基线主库 1180ac6e076c0316b380b1473cbdb8d7b183af33，docx-js b58bcaf73d30c05f398142340e1d065cc380c2b6，网站 1ce9a7fd69a472b97a3d6775a63b949ae3fc7a99。主库 AGENTS.md、三个索引及未跟踪资料已存在，子库干净，三库暂存区为空。仅改两个转换端，未修改网站共用文件。macOS ARM64，Node 25.1.0，Go 1.25.0，CGO_ENABLED=0，Python 3.10、Pillow 9.3.0。运行时沿用 goja、Lua、CSS 和原安全预算。

|对象|SHA-256|
|---|---|
|dist/manifest.json|59b1e0ae1606132718c90d8fe9bac69edc1d6220e8a868230a99de911eab49f3|
|dist/pandoc.wasm，与清单一致|73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351|
|海岸.docx|fbbc935ae7991aa735313c284d3b737aad6e84dd6efd112c6f4216f1002fc6de|
|empty.docx|b975a00a1f8fc3089477a87164470e184e33b051cc58f6c099342a6e3c3c4148|

[原始文件哈希](before/hashes.json)与[复测文件哈希](after/hashes.json)包含封面、书及截图。Go 文件和 JAR 哈希见各轮 summary.json。原始稿由 [publication.py](../oracle/publication.py) 调用 sample.py 后直接写 OOXML 与 PNG，不经过 Word。海岸稿包含 Lin; Kim、fr-CA、日语 run、带 & 的简介、主题、URN 和内部最后编辑者标记。empty 只将六项 DC 属性置为空白。override 复用海岸稿，指定本地封面.png、Override、Sam、de，JS 用 --title/--author/--language，Go 经 -- 后的 -M 参数传递。未请求网络封面。

## 定位及修复

1. Go 读取阶段漏掉 word/a/same.png 和 word/b/same.png。仅改变为 media 子目录后恢复两种媒体。4e87fdc 在临时副本按完整部件名建立内部 PNG、JPEG、GIF 别名，保留同一部件重用，跳过外部和越级路径。通过三处 blip 关系按原始字节比对。其他路径变体和格式未穷举。
2. JS 读取与写入均缺核心标识符映射。118fb46 仅从 Dublin Core 命名空间读取 identifier，显式值优先，空值沿用生成逻辑。
3. Go 传入写入器的元数据缺语言、标识符和简介。6939196 在增强 AST 中按根关系读取核心属性，仅补缺失字段，保留最终参数覆盖。创建及修改时间不映射为出版日。
4. Go 在规范化时遗失 run 语言。cf332d8 在读取 JSON 后、Lua 前将明确的 data-docx-lang 保留为标准 lang，已有 lang 优先。未验证复杂多文字系统的语言推断。

[独立资源遍历](../oracle/publication_graph.py)从 container 找 OPF，经 spine、导航、NCX、XHTML、CSS、图片逐级解析，核对登记与目标。只面向上述受控夹具，CSS 解析限常用 url 与 import，不能替代通用 CSS 解析器或隐私审计。[报告程序](../oracle/publication_report.py)从原稿关系和核心属性构造期望，用同名书的图、正文、截图和 EPUBCheck JSON 判定。解包文件可由 publication-view.sh 在新输出目录重建。
