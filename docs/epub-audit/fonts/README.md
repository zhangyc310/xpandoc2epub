# 11 字体、字形与符号完整性

**两端已修复扩展 I 区字体槽位。本机仍有两个扩展字显示空框。** [逐项台账](glyphs.csv) 按 15 个正文位置 × 两种配置记录 30 行，每行同时列两端。21 行通过，5 行允许差异，4 行显示失败。源稿缺失 0，无法判定的行 0。不能据此推断所有 Unicode 字符或设备均通过。

## 开发方案和样本来源

1. 固定主仓库 84904cfc、docx-js 6ce2d95e、网站 263b5a76 的转换基线。用 [生成器](../oracle/font_sample.py) 复用 C01-字符格式.docx 的主题、样式等包结构，替换正文和字体表。缺 C01 时使用归档样本的同一包结构。仅纯程序合成，未使用真实稿或 Word 另存稿。Python 3.10.4、fontTools 4.38.0。[原稿](before/Fonts.docx) 与 [复测稿](after/Fonts.docx) 逐字节相同，SHA-256 为 `1e4892557e8ea6ced922fe703eb96effeadac8dd36c4a895d1999d6a3d3283a4`。
2. [基准程序](../oracle/font_unpack.py) 按 word/document.xml 每段唯一 r1 与 ch001.xhtml 同序段落匹配，保留重复勾号各自的上下文。读取直接 rFonts、minorAscii → theme1/minorFont/latin 等线、w:t 和 w:sym。[期望](after/expected.json) 的特殊映射为 Wingdings F0FC → U+2714、Symbol F061 → U+03B1。位置与槽位仅针对本样本。p3 是 q + U+0301，p4 是飞机 + U+FE0E，p6 核对实绘粗斜体。p12 私用区正文与 p14 符号元素分开检查。
3. 字体表 f0/f1 分别指向 word/fonts/0.odttf 和 1.odttf。两份均为本测试手绘的三角形，U+E111，非第三方字体。AuditTriangle 的 OS/2 fsType=0，AuditBlocked 模拟受限 fsType=2。开启时两端各打包一份，按 OPF 标识恢复阅读副本中的 IDPF 字体并逐字节比对许可字体，原 EPUB 不变。关闭时均无字体。RSC-004 仅说明 EPUBCheck 跳过混淆内容，实际载入另由 Chrome 检查。
4. [基线](before/true/Fonts-js.view.json) 的 p13 在两端首选 Georgia。最早错误发生在 docx-js 的 script-splitter.ts 与 [Lua 字体分类](../../../filters/lib/font.lua)，两者在 U+2EBEF 后跳过扩展 I。补 U+2EBF0–U+2EE5D 后首选 Songti SC，CDP 返回 STSongti-SC-Regular。[解包差异](after/code.diff) 包括语言标记和样式类变化。[逐图像素差范围](after/pixel-diff.json) 采用左上右下坐标。未更改 WASM、Go 运行依赖或安全预算。
5. [浏览器检查](../oracle/font_view.cjs) 用 Chrome 159.0.8154.113 + Playwright 1.44.0 隔离路由加载解包 XHTML。按 320、390、768 px × 16、20、24、32 px 比较两端和开关各 48 个修复前后页面，共 96 张图。每个段落读取实际字体、Range 边界、中心命中与相邻框，再由 [像素程序](../oracle/font_report.py) 检查墨迹和空框。复测 720 个段落观察中未发现越界、遮挡或字号未生效。截图示例为 [JS 前](before/true/Fonts-js-320-200.png)、[JS 后](after/true/Fonts-js-320-200.png)、[Go 前](before/true/Fonts-go-320-200.png)、[Go 后](after/true/Fonts-go-320-200.png)、[关闭嵌入](after/false/Fonts-go-320-150.png)。

## 证据与边界

- p2 U+20000 与 p13 U+2EBF0 在修复后共 96 次实绘均为空框。针对 [本机覆盖扫描](coverage.txt)，三个 macOS 字体目录中 769 个字体面仅 LastResort 的模板覆盖这两个码点。原稿没有相应嵌入字形。未伪造或引入未经授权的字体。p7、p8 的正常回退共 4 行，关闭嵌入导致 p11 私用字缺形 1 行，均列允许差异。开启时 p11 的 24 次均用 AuditTriangle。实际字体名不能证明轮廓正确。
- 临时响应副本中阻断字体 URL 2 次，篡改 p14 勾号 4 次，删除 p3 组合重音 4 次。复测 10/10 检出、0 漏检、0 额外误报，见各 *.view.json 的 faults。基线另有真实 slot13 错误。空框判据针对该样本，未验证一般符号的误报率。样本无交互，不适用点击跳转。其他平台、专用阅读器、Word 字形对照、线上和真实用户稿未执行。其他字体文件、复杂主题继承和异体字轮廓未知。
- [引擎哈希](after/engine.sha256) 中第一行为清单文件本身，第二行为 WASM，与清单字段及内嵌副本核对。EPUBCheck 5.3.0 对前后 8 本均为零错误零警告。[前开](before/true/summary.json) · [前关](before/false/summary.json) · [后开](after/true/summary.json) · [后关](after/false/summary.json)。docx-js 样式测试 16 项通过，standalone go test 通过。网站同步 bundleId f734deda0f647188，逐文件校验源码、资源和许可证，typecheck、build、npm test 通过。网站重复运行时共用 test-output 曾出现 REG-05、REG-06 读取错误，串行单跑 27 本核心测试产物通过。未部署。

## 从项目根目录复测

使用 Node 25.1.0、Go 1.25.0、Python 3 + fontTools、Pillow、可解析的 playwright 和 Chrome。使用新的输出目录。脚本返回成功仅表示自动断言成立，另查 glyphs.csv 的显示失败。读图副本按需解包，已归档的 EPUB 保留原始字节。

```bash
export PATH="$HOME/.nvm/versions/node/v25.1.0/bin:$PATH:/opt/homebrew/bin"
export EPUBCHECK_JAR="$HOME/.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar"
p=docs/epub-audit/oracle
bash "$p/fonts.sh" "$(mktemp -d)/fonts"
python3 "$p/font_coverage.py"
(cd docx-js && node --test packages/ir-style/test/*.test.mjs)
(cd docs/go-wazero/standalone && CGO_ENABLED=0 go test .)
(cd sites-docx && npm test && npm run typecheck && npm run build)
```
