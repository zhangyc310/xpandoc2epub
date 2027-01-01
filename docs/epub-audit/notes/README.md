# 05 脚注、尾注与返回关系

本机普通可回流 EPUB 专项。两个样本共 21 次引用，包含 16 次脚注和 5 次尾注。按部件和 ID 区分 20 个注体，另排除 7 条分隔或续接定义。基线有 16 个引用位置至少一端不符合要求。修复后，默认导出和启用预览导出分别有 21 个位置双端一致。重复导出不增加样本数。

[逐项 CSV](notes.csv) · [原稿图](source.json) · [双端链接图](graph.json) · [解包差异](xhtml.diff.txt) · [交互和边界](browser.json) · [故障注入](faults.json) · [方案与样本来源](plan.md) · [完整重放日志](replay.log.txt)

## 两端结果

|项目|基线|复测|
|---|---|---|
|C11 的 14 次引用|JS 的 11 条脚注使用 ol 的连续序号，未体现圈号和分节重启。Go 链接图通过|正文、注体标签、注体内容和回链两端均匹配|
|合成稿的 7 次引用|JS 的第二次引用返回首次落点。两端给 ※ 再加自动序号，漏框内 B。Go 丢失列表层级|按引用实例编号，顺序为一、※、二、I、A、B、II。脚注 9 的图片字节、公式 x、列表和外链均匹配|
|Chrome 开关脚本|JS 末段两处窄屏点击超时，重复引用两种模式均回错。Go 跨章尾注仅跳转|84 次正向与返回均到原锚点。启用脚本的 42 次均检查摘要开头、关闭恢复焦点、再打开及查看原注。禁用脚本的 42 次直接跳转|
|布局|修复前 96 组|修复后 96 组。8 个章节或注释文件 × 3 宽度 × 4 字号。普通文本 Range 未发现超过 1 px 的越界或达到检测阈值的重叠|
|故障注入|临时 DOM 副本交换两个注体、改错返回地址、复制相邻编号|双端各 3 次全部检出，共 8 个预期受影响行。漏检 0，额外报警 0。未污染原 EPUB|

**EPUBCheck 5.3.0** 每本独立运行。基线 [C11](before/summary.json)、[合成稿](before-rich/summary.json)、[预览](before-preview/summary.json) 共 8 本，最终 [默认](final/summary.json)、[预览](final-preview/summary.json) 共 8 本，均无错误或警告。开发中间批次也逐本执行，保留在本机。转换器的字体未验证提示与 EPUBCheck 分开看。

## 截图对照

Chrome 159.0.8154.113 直接打开解包 XHTML，加载书内 CSS 和脚本，阻止 HTTP(S) 请求。高度 844 px。布局在禁用脚本下测 320、390、768 px 和根字号 100%、125%、150%、200%。实际点击和弹窗在 390 px、100% 下测。截图保留合成稿各章节的 320/200%、390/100% 和首条预览。

|观察位置|修复前|修复后|
|---|---|---|
|JS 文本框|[空白](before-preview-Notes-js-ch002.xhtml-320.png)|[框内 B](final-preview-Notes-js-ch002.xhtml-320.png)|
|JS 脚注标号及返回|[连续序号](before-preview-Notes-js-notes.xhtml-320.png)|[按引用顺序](final-preview-Notes-js-notes.xhtml-320.png)|
|Go 自定义符号|[二](before-preview-Notes-go-ch001.xhtml-390.png)|[※](final-preview-Notes-go-ch001.xhtml-390.png)|
|Go 框内文字及列表|[缺引用及列表编号](before-preview-Notes-go-ch002.xhtml-320.png)|[B 和十进制列表](final-preview-Notes-go-ch002.xhtml-320.png)|
|JS 预览|[缺节号时出现 undefined](before-preview-Notes-js-ch002.xhtml-popup.png)|[省略未知节号](final-preview-Notes-js-ch002.xhtml-popup.png)|

## 复测

从 xpandoc 根目录运行。目标目录须尚不存在。需本机 probe 中的 C08、C11，独立 docx-js、sites-docx 构建依赖，Python lxml、Playwright、Chrome、Go、Java 和锁定 JAR。当前机器使用以下命令。

~~~bash
export PATH="$HOME/.nvm/versions/node/v25.1.0/bin:/opt/homebrew/bin:$PATH"
PYTHON=/usr/local/bin/python3 bash docs/epub-audit/oracle/notes.sh "$(mktemp -d)/replay"
~~~

[一键入口](../oracle/notes.sh) 创建纯程序稿并与子仓库夹具逐字节比较，构建两端，执行注释测试、Go 测试和 vet，重新导出 8 本书，检查图、注入故障、运行浏览器和结果断言。新目录只生成当前版本，历史基线另存于本目录。复查存档可运行以下命令，第二条还要求当前二进制与存档一致。

~~~bash
/usr/local/bin/python3 docs/epub-audit/oracle/notes_audit.py docs/epub-audit/notes
/usr/local/bin/python3 docs/epub-audit/oracle/notes_verify.py docs/epub-audit/notes
~~~

## 边界与未覆盖项

- **允许差异** C11 的 eachPage 在同节连续排为④⑤，原文对纸页①②的说明保留。eachSect 在新节从 1 重启。允许章末、书末或独立 notes.xhtml，实际跨章地址见链接图。重复引用采用每次独立注体副本和回链。
- **失败与误报** 最终规定样本断言无失败。开发时提取器曾把 w:pPr 内的 sectPr 提前到段首，误报 C11 四个位置。已改为所属段落结束才切节。浏览器基线失败保留在 browser.json。
- **源稿缺失和未知** 未取得用户真实业务稿。没有跨运行自定义符号、混合锚点文本框、多级注内列表或长跨章预览的独立预期，不能外推。C11 的具体 Word 构建号和生成历史未知。
- **未执行** 未在 Word 重存，未用第三方分页阅读器、触屏设备或其他主机验收。未访问外链。未对所有字号逐一点击，未做整套项目全量回归。文字几何检测不含数学内部字形、图片像素和所有可能的 CSS 遮挡。未发布、推送或测试线上网站。
- **不适用** 禁脚本时的预览及关闭、纸页布局、续接分隔线与逐页自动重启、无障碍专项和页眉页脚声明。
