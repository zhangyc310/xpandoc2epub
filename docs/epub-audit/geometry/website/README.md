# 网站无缓存组织图重建与四栏复验

[完整四栏对照](compare.html) · [390 px / 100%](compare-390.png) · [320 px / 200%](compare-320.png) · [网站转换界面](website.png)

Word 一栏来自 Microsoft Word 16.118.1 对[冻结测试副本](../ports.docx)的[原始 PDF](../word/ports.pdf)。网站、docx-js、Go 三栏是本轮分别重新生成的 EPUB，按相同 Chrome 159.0.8154.113 环境解包阅读（统一关闭 GPU 加速，避免首张截图底部出现重复绘制）。原稿 SHA-256 为 `b3b3bdd0c7ebdcea8d0333c0af3e53cbfbbc7840c5c26d38b0736edbfd486197`。该样本为程序从 Word 保存的组织结构图衍生的无缓存测试稿。

网站提交 cff941e、263b5a7，Go 提交 263c63b。本机运行 http://127.0.0.1:43127/，从 Chrome 文件选择器选择原稿，点击转换，检查预览 iframe，点击下载并保存实际输出。未发布到正式域名或 Sites。网页预览和 EPUB 都有五个组织节点和四个流程节点，两个“复核”分别保留。[修复前四栏截图](before-layout.html)保留了此前的标题和留白。

## 文件名和页边距复验

网站预览、网站下载版与 Go 正文均无自动生成的 ports 一级标题。书名为空时，文件名仍用于出版元数据、导航和独立扉页。原有一级标题和显式书名保留，网站另测了显式书名与文件名相同的情况。

网站正文改用与 docx-js 一致的四边 8 px 外边距和零内边距。三端共 36 组均未出现正文 h1，左右各留 8 px。390 px 下流程图宽 374 px，320 px 下宽 304 px。网站保留原有段距和行高。逐组核对后，三端流程图的起点、宽度和高度均一致。Word 纸页仅作为图形基准。

- [网站下载文件](ports-site.epub) · [docx-js](ports-js.epub) · [Go](ports-go.epub) · [文件哈希及检查结果](summary.json) · [网站 EPUBCheck](ports-site.json) · [浏览器信息](browser.json)
- [几何记录](ports.json) 中三端的节点、折点、方向和标记验收结果一致。与 Word PDF 比较，消除纸页平移后，组织图节点最大坐标或尺寸误差 0.2271 pt，路径最大偏差 0.2546 pt。[36 组边界](bounds.json) 覆盖 320、390、768 px 和 100%、125%、150%、200%，未发现图形越界或标签超框。
- 网站首次检查时读取阶段丢失备用内容中的纯矢量画布，预览清理阶段移除绘图 SVG。现选择受支持的 Word 画布分支，并从内部数据模型生成有向组织关系。只保留允许的 SVG 图元和属性，自定义 Lua 后仍检查原始内容。网站使用已提交的本地模块，不需联网获取布局数据。
- 测试覆盖本样本的单个可识别 orgChart1 模型。多图歧义、其他 SmartArt 模板、超过 64 个节点的树和其他阅读器未经此轮验收。网站 npm test、npm run typecheck、npm run build 均通过。三本 EPUB 均通过 EPUBCheck 5.3.0。

## 复测

先在 sites-docx 目录启动 `npm run dev -- --host 127.0.0.1 --port 43127`。在内核仓库根目录使用已安装 Chrome、Playwright、Node 25.1+、Go 和第 10 阶段 Python 依赖的环境运行以下命令。

```bash
set -e
(cd docx-js && npm run build)
bash docs/go-wazero/standalone/build.sh
a=docs/epub-audit
out=$(mktemp -d)
python3 -B "$a/check.py" "$out" "$a/geometry/ports.docx"
node "$a/oracle/organization-site.cjs" "$out"
java -jar "$HOME/.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar" "$out/ports-site.epub" --json "$out/ports-site.json"
python3 -B "$a/oracle/geometry.py" "$out" --site
node "$a/oracle/organization-compare.cjs" "$out"
echo "$out/compare.html"
```
