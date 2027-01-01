# 开发方案与可复现输入

本轮按 [Word 实际渲染判据](word/README.md) 补充 PDF 对照，使用下方同一入口。结果目录内 compare.html 包含全部三栏原图。原有 after 作为本轮修复前基线。下文记录第一轮的制样方法与测试背景。

起点 xpandoc f670fa33b89f4f97ef268e4c48df5adc1fee5420、docx-js 8ef973eced94bc6ca457be2178691b39ad145fb6、sites-docx a9dd36399126eaa60efd3679f9ca31188a66f908。先重建双端，复测 [混排](regression/control.json) 与 [凹口](regression/control-notch.json)，冻结新样本和输出，再分别修改路径和无缓存回退。双端使用同一 DOCX。全部哈希见各批次 summary 和 [引擎记录](hashes.txt)。

## 样本

[生成器](../oracle/geometry_sample.py) 读取冻结测试稿，向新目录排他写入。Python 3.10.4、lxml 4.9.1、Pillow 9.3.0、NumPy 1.23.5。本阶段两份均为纯程序派生，未送入 Word。生成器后来固定 ZIP 时间，重新制样核对所有内部部件字节一致，整包哈希以以下冻结件为准。

- [tiles.docx](tiles.docx) SHA-256 ee02323329964a10cf01320da3beacbedbc513c942b69d2dad83b7989a2c6014。源为 [Word 16.118.1 mix](../mixed/README.md)。替换为 400×400 不对称四色角标，保留左右 25%/12%、上下 10%/15% 裁剪、非零 chOff、多级非均匀缩放、旋转、镜像、矩形和连接符。各媒体内容相同，异图交换另由原混排样本验证。
- [ports.docx](ports.docx) SHA-256 b3b3bdd0c7ebdcea8d0333c0af3e53cbfbbc7840c5c26d38b0736edbfd486197。源为 [Word 16.118 graph](../relations/README.md)。删除 drawing1 缓存和引用，保留数据模型。将 102 移入非零原点组，与 103 同名。110、111 分别改为 curvedConnector2、bentConnector2。
- [notch.docx](../mixed/notch.docx) 为 Word 16.118.1 保存的合成稿，SHA-256 a735b8779fccc711888dee1e917a362e9082730f4ba9d98ec01201b6f89b2dcb。复用 [分段透明轮廓检查](../mixed/notch-view.cjs)。

## 判据与复测

[矩阵模型](../composite/source.py) 从部件关系取媒体与裁剪。按父矩阵、中心平移、旋转、镜像、组比例、子坐标原点逆平移的顺序相乘。将局部裁剪框的角点映射到场景，用 Chrome DOM.getBoxModel 比对，容差 1 px，裁剪比例误差 0.002。按同级顺序判断矩形与图片的预期前景。截图在四角向中心内移 18% 处取色，单通道差小于 55。凹口另按不透明像素判断。

[端口检查器](../oracle/geometry.py) 从 stCxn、endCxn 的 id 和 idx 取矩形端口，用 12700 EMU/pt 换算，以 [DrawingML 预设定义](https://raw.githubusercontent.com/apache/poi/trunk/poi/src/main/resources/org/apache/poi/sl/draw/geom/presetShapeDefinitions.xml) 确定控制点。将输出局部路径映射到画布，核对唯一匹配、命令、折点、切线与末端标记，容差 0.02 pt。组织图按 dm 关系、parOf、srcOrd 和 asst 计算可见句子。

从 xpandoc 根目录执行。Node 25.1.0、Go 1.25.0、Java、已安装 Playwright 和 Chrome。入口重建 docx-js、CGO_ENABLED=0 单文件程序，核对 WASM、JAR 和每本书，生成新的解包目录、截图、JSON 及注入记录。省略 --full 只跑新样本。Go 运行本身无需 Node 或浏览器。

```bash
export PATH="$HOME/.nvm/versions/node/v25.1.0/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"
export EPUBCHECK_JAR="$HOME/.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar"
bash docs/epub-audit/oracle/geometry.sh "$(mktemp -d)/books" --full
node tests/unit/run-lua-probes.mjs
(cd docs/go-wazero/standalone && CGO_ENABLED=0 go test ./...)
(cd sites-docx && npm run typecheck && npm test && npm run build)
```

本次逐个执行完整旧套件，再用新入口重跑两份专项。旧版证据可复制 before 至临时目录后执行 composite/source.py 临时目录 --tiles、node composite/view.cjs 临时目录 --tiles 和 python3 oracle/geometry.py 临时目录 --before（路径均相对 docs/epub-audit）。不要覆盖已归档结果。
