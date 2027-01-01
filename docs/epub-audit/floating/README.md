# C08 Word 浮动图、点击关系、文本框内图与正文环绕

[C08 组合与画布子图、父子变换和同段多图环绕](../composite/README.md) · Word 样本、四角测量与碰撞回归。

## 原稿与判据

两份文件均从已有图片通过 OOXML 辅助构造，再由本机 Microsoft Word 16.118.1 实际打开、保存并关闭，检查以保存后的 XML 为准。[构造程序](create.py) · [同段变体](wrap/create.py) · [Word 保存脚本](save.applescript)。日常复测读取冻结文件，不调用 Word。生成器使用排他创建，重新制样应在独立副本目录操作。

|样本|正文位置|SHA-256|
|---|---|---|
|[float.docx](float.docx)|图后独立长段落，三阶段对照|a7164a21854a96b80a853457bdc282ce015a3ecb2c9d9ef1cf66ce68936e2888|
|[wrap.docx](wrap/wrap.docx)|浮动图与长正文同段，补充验收|640d2eab1681b997de511058596e7bf143dc6935d4fef08b2010e2e7a5121133|

[原稿提取](check.py) 直接读 ZIP、关系和 DrawingML，排除本样本的 mc:Fallback 副本，按图所在段落、docPr ID、顺序、媒体 SHA-256 和链接目标关联。四图复用一份媒体，四边裁剪依次为左 25%、上 10%、右 12%、下 15%。[主样本原稿数据](after/source.json) · [同段原稿数据](wrap/books/source.json)。

|对象|位置|角度|翻转|点击关系|
|---|---|---:|---|---|
|River|wp:anchor 左浮动，wrapSquare|35°|水平和垂直|有|
|Mountain|wp:anchor 右浮动，wrapSquare|325°|垂直|有|
|Forest|行内对照|90°|水平和垂直|无|
|Garden|Box 内 w:txbxContent 子图|15°|垂直|有|

## 源码、提交与验证顺序

起点为 xpandoc a9ff8ae、docx-js 3759ada、sites-docx a667a30。未改动 WASM，Go 宿主以 CGO_ENABLED=0 构建。工具和输入输出哈希见各阶段 summary.json。

1. docx-js d671a1e 在 drawing-processor.ts 遍历文本框段落，复用子图自身 IR 变换和裁剪，避免消耗正文图片序号。原先 Garden 只有原始尺寸。附 drawings.test.mjs。
2. xpandoc 3069bce 在 standalone/forms.js 选择带图的 WPS 文本框，避免兼容分支使子图成为外部 figure，filters/lib/drawing.lua 依子图 ID 处理文本框内的 Image。中间版本保留尚未修复的链接失败。
3. docx-js 9d4d753 在 body-reader.ts 解析 wp:docPr/a:hlinkClick，按部件关系生成单图链接，已有外层链接优先。附 SDK picture.test.mjs。
4. xpandoc fb56940 在 Go 嵌入式 forms.js 将有效外部点击关系规范化为临时输入的 w:hyperlink，复用 Reader 和 Lua。拆分混排 run，保留文字边界，附 forms_test.go。两端新增路径仅处理 HTTP、HTTPS 和 mailto，本次浏览器实测 HTTPS。
5. sites-docx 292b8b9 同步共用 Lua、清单和源码。核验 27 项资源、3022 项归档内容、分片合并及 WASM SHA-256。bundle 5272152b5dd8ebe4。[网站测试、类型检查、构建](site.log) 均通过，未部署。
6. xpandoc 9a4ec12 新增同段环绕测量和临时副本故障注入。

## 三阶段实测

Chrome 159.0.8154.113，320、390、768 px 各测字号 100%、125%、150%、200%。每阶段 2 端 × 4 图 × 12 条件。以下按失败记录去重，同一记录可有多项属性错误。

|阶段|docx-js|Go + wazero|EPUBCheck 5.3.0|
|---|---|---|---|
|[基线](before/views.json)|36/48 链接失败，其中 12 条还缺裁剪、变换|36/48 链接失败，其中 12 条还脱离文本框|[双端零消息](before/summary.json)|
|[仅修复文本框](box/views.json)|36/48 仅链接失败|36/48 仅链接失败|[双端零消息](box/summary.json)|
|[最终](after/views.json)|0/48 失败|0/48 失败|[双端零消息](after/summary.json)|
|[同段补测](wrap/books/views.json)|0/48 失败|0/48 失败|[双端零消息](wrap/books/summary.json)|

[浏览器程序](view.cjs) 核对图片加载、裁剪窗口、DOMMatrix、尺寸、浮动侧、框内归属、段落文字、链接地址和中心点命中。逐文本节点用 Range.getClientRects 检查行片段与图片变换后外接矩形的交叉，两轴均超过 1 px 报错。48 条同段浮动图记录均在预期一侧发现正文，JS 每次 4–8 个行片段，Go 5–8 个。没有观察到本样本的原生遮挡，未为此修改布局规则。测量为矩形近似，不等同于逐像素检查。阻止外部访问，不验证目标站点。

|引擎|解包 XHTML|390 px 截图|320 px、200% 同段截图|
|---|---|---|---|
|docx-js|[前](before/js/EPUB/Text/ch001.xhtml) · [中](box/js/EPUB/Text/ch001.xhtml) · [后](after/js/EPUB/Text/ch001.xhtml)|[前](before/js-390.png) · [中](box/js-390.png) · [后](after/js-390.png)|[同段](wrap/books/js-320.png)|
|Go + wazero|[前](before/go/EPUB/text/ch001.xhtml) · [中](box/go/EPUB/text/ch001.xhtml) · [后](after/go/EPUB/text/ch001.xhtml)|[前](before/go-390.png) · [中](box/go-390.png) · [后](after/go-390.png)|[同段](wrap/books/go-320.png)|

每阶段目录含两本 EPUB 和完整解包内容。[故障注入程序](negative.py) 在临时副本分别改错链接、去变换、改裁剪、换浮动侧、移除框关联及制造遮挡。[12 次注入](after/mutations.json) 全检出，目标属性 144/144 条命中。遮挡还触发两条相邻图边界告警，不重复计入检出数。干净对照零告警。

[JS 122 项](js.log) · [Go 全包](go.log) · [C08 原有 102 对象、306 次测量、每端 8 项注入](c08.log) · [行内链接 192 条](links.log) · [独立复跑](repeat.log)。

## 复测

主仓库根目录使用项目已有 Node 25.1+、Go、Python 3 与 lxml、Playwright、Chrome、锁定的 EPUBCheck。前两条仅源码变动后需要。最后一条使用新目录运行双样本双端检查和故障注入。

```bash
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
bash docs/epub-audit/floating/run.sh "$(mktemp -d)/books"
```

边界包括单层 WPS 文本框内的行内图片、左右方形环绕、同一 HTTPS 目标。多层组合、画布子图、内部书签、不同目标间互换、紧密或穿越环绕、浮于文字上方和下方的效果尚未证明。同段样本在修复后增加，没有独立的修复前产物。
