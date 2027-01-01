# 开发方案与样本来源

## 基线和环境

开始时 xpandoc 为 ce0c86bdaf80f9b67d858523884f7ca47349be73，docx-js 为 fd06848b302d99c51cfa7db39d215ae398f0ef0c，sites-docx 为 ade20863b7dacec04cc75ee0ef70d95932d9a853。三个索引均为空。主仓库已有 AGENTS 和三个目录页修改及未跟踪文件，保留原差异。网站无改动。

本机 darwin/arm64，Go 1.25.0，Node 25.1.0，Python 3.10.4。使用原生 JS SDK CLI 和 standalone/build.sh 的 CGO_ENABLED=0 单文件程序。Go 内嵌 wazero、WASM、goja、Lua 和 CSS，未改预算。Node 和 Chrome 用于构建或验收。未使用本机 Pandoc。对照 [完整哈希](hashes.txt) 和各批次 summary.json 中的 JAR、程序、输入和输出 SHA-256。

- manifest.json 为 59b1e0ae1606132718c90d8fe9bac69edc1d6220e8a868230a99de911eab49f3
- pandoc.wasm 为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351，与清单一致
- 最终完整重放 Go 为 fb8601f15afea12028c4fe1ff43b0081396d361c3606723ec102c398f3c63fae。程序含 Git 构建信息，重新提交后构建哈希可变。归档使用本次重放对应的双端输出和截图。

## 来源和原稿判据

1. probe/C11-脚注与尾注.docx 为本机已有排版探针。app.xml 标记 Microsoft Office Word 16.0000。未据此推定用户真实稿或具体生成工具。SHA-256 为 461e66af4882e942446d8cad2ad73bd0252d10c6ae9d470f6041ea5b95270c1b。
2. [Notes.docx](Notes.docx) 由 [notes_sample.py](../oracle/notes_sample.py) 直接创建 OOXML，固定 ZIP 时间戳，未经过 Word。SHA-256 为 aa2715afbef28f5d87d268a3d932776e6dc2578761aba9ef0b9a84a9c6477810。复用 sample.py 样式和 probe/C08-图片与绘图.docx 内 word/media/image1.png，C08 包 SHA-256 为 14442b8c0cd43758c2fe736c96d22f47a0d788c581d1b26059a84744bc4834f2。重复 ID 是压力用例，不断言 Word 会以这种形式保存交叉引用。
3. [独立程序](../oracle/notes_audit.py) 通过 document.xml.rels 找注释部件，按类型及 ID 建表，剔除 separator、continuationSeparator 和 continuationNotice。按正文路径、前文、节设置与实例顺序生成预期。按 OPF spine 读 XHTML，解析相对链接，反向核对文件和 fragment。注体正文去排版空白、标签和返回文案后比较。列表项、图片关系和字节、数学标识符与外链另验。程序仅针对这两份已知结构，无法由它证明任意文档的语义空白或全部公式等价。
4. [浏览器程序](../oracle/notes_view.cjs) 分别启用和禁用脚本，以真实点击进入注体并点击返回，检查 URL 和可见位置。预览只提供文本摘要，完整对象由原注承载。重叠阈值是文字矩形水平交叠超过 2 px 且垂直交叠超过较小高度的 55%。[断言](../oracle/notes_verify.py) 逐条核对覆盖、摘要前十个非空白字符、焦点、弹窗边界及布局。

## 定位和实现

|责任层|改动与回归提交|
|---|---|
|JS 引用实例和注体顺序|原先只记首个引用且后续重写注体编号。1526aba 分配独立目标，031c2ad 依引用顺序排列。|
|JS Reader、计数器、序列化|50e7d45 捕获同运行紧随的 w:t 标记，匹配注体首个独立标记，免占号。脚注明确显示标签，避免原生列表覆盖分节编号。|
|JS 绘图|705fa23 在 VML 转 SVG 清空子内容前保留带引用的纯段落文本框，就地回流。包含 CLI 测试。|
|JS 预览|a3484e3 窄屏底部面板等点击触发，避免 hover 截获点击。97d370a 缺少节号时不显示节号。|
|Go 临时输入|deb9a90 对独立、无混合正文和分节属性的 VML 锚点保留框中引用段落。|
|Go 读取与 Lua|e64add4 按类型和 ID 恢复同运行自定义符号，在独立版构建副本调整 Lua 计数。未更改网站共用源文件。|
|Go 注内列表|c6f30dd 从编号定义恢复可按段落对齐的一级十进制列表，已有原生列表保持。未覆盖嵌套、覆盖和复杂续号。|
|Go 预览|feaab3b 仅在请求预览时向独立版书末尾注传递最多 4096 字节的纯文本。跨章不联网。超过范围仍可跳转。|

注释源码测试分别在 docx-js/packages/rich-objects/test/notes.test.mjs 和 docs/go-wazero/standalone/notes_test.go。Go 的实现只对独立版生效。未改网站部署、共享滤镜源码、WASM 或 Haskell。
