# 06　样式继承与最终 CSS

[开发方案与来源](plan.md) · [逐属性台账](cascade.csv) · [最终六本书与哈希](summary.json) · [故障注入](faults.csv) · [一键入口](../oracle/styles.sh)

双端重新转换相同输入。两份合成稿的 11 条可判定差异全部修复，既有 C03 的 975 条检查保持通过。统计单位是同一原稿位置的一项属性，同时对照两个引擎。截图、故障注入和多档布局不重复加入属性数。

|样本|通过|允许差异|未知|失败|修复前|
|---|---:|---:|---:|---:|---|
|C03|975|0|0|0|[975 条对照](pre/cascade.csv)，含旧继承台账的 27 个键|
|Echo|69|14|9|0|[8 条失败](before/cascade.csv)，Go 端|
|DefaultOn|71|14|10|0|[3 条失败](defaultBefore/cascade.csv)，JS 端|
|合计|1115|28|19|0|1162 条|

## 差异和责任层

- **继承下划线**。Reader 已交付 Base 的 single，Lua 因预期存在语义下划线而跳过普通单线，p2、3、4、5、11 缺线。150bf92 恢复输出，p6、7 的 none 仍关闭。中间版本使 C03 已有 strong/u 外层再画一条线。4d0245c 对完整语义包裹跳过重复装饰。[原图](pre/go-underline.png) → [中间图](intermediate/go-underline.png) → [最终图](go-underline.png)。原图和最终截图 SHA-256 相同，C03 两端解包 XHTML、CSS 分别与原始基线一致。
- **表格条件**。29244e0 把布局阶段已确认的首行条件传入运行样式计算。原来外层条件色被内层 docDefaults 覆盖，p10 从 123456 恢复为 885522。p11 表格与段落各开启一次粗体，最终为 normal，保留主题色 156082。
- **编号**。c6234ab 将已解析的 lvl/rPr 颜色按颜色策略传给文字标记。p12 的 1. 从 000000 恢复为 551199，正文保持 123456。[原 CSS](before/Echo-go/EPUB/styles/stylesheet2.css) · [最终 CSS](Echo-go/EPUB/styles/stylesheet2.css) · [最终 XHTML](Echo-go/EPUB/text/ch001.xhtml)
- **默认粗体开启**。docx-js 4b4ecc3 纠正段落、字符与表格层相对文档默认值的粗斜体计算。p2、4、10 恢复粗体。循环样式 p9 观测也变了，仍归未知。[原 CSS](defaultBefore/DefaultOn-js/EPUB/Styles/styles.css) · [最终 CSS](DefaultOn-js/EPUB/Styles/styles.css) · [最终 XHTML](DefaultOn-js/EPUB/Text/ch001.xhtml)

|Chrome 解包阅读，390 px、100%|JS|Go|
|---|---|---|
|Echo|[前](before/Echo-js390.png) · [后](Echo-js390.png)|[前](before/Echo-go390.png) · [后](Echo-go390.png)|
|DefaultOn|[前](defaultBefore/DefaultOn-js390.png) · [后](DefaultOn-js390.png)|[前](defaultBefore/DefaultOn-go390.png) · [后](DefaultOn-go390.png)|
|Echo，320 px、200%|[前](before/Echo-js320.png) · [后](Echo-js320.png)|[前](before/Echo-go320.png) · [后](Echo-go320.png)|

## 验收和边界

两份合成稿 × 两端 × 320、390、768 px × 100%、125%、150%、200% 共 48 组。以 16 px 为根字号基准，每组检查 12 个文字 Range 和 1 个编号，624 个位置未发现越界、祖先裁切、中心遮挡或超过 1 px 的矩形重叠。保存 [JS](Echo-js.json)、[Go](Echo-go.json) 及 [默认开启 JS](DefaultOn-js.json)、[默认开启 Go](DefaultOn-go.json) 的逐档值。测量不含书名页与自动生成的章标题。中心命中不能排除局部字形遮挡。

12 次临时 DOM 故障均检出，漏检 0，非目标属性新增误报 0。每次重载后隔离注入，分别让 p6 退回上层色、反转 p5 粗体、让 p7 重新出现斜体。检验的是最终效果，未修改原 DOCX 或正式 EPUB。

- 允许差异含 14 条单倍行高系数调整和 14 条 1pt 边线设备像素取整。未知为缺父和循环两段的 19 条记录。
- 源稿缺失方面，计划内 3 份均可读取，未提供有可核验出处的用户真实稿。两个新增样本均为程序生成。未执行 Word 另存、真机阅读器、字形实际字体确认、全书逐像素检查、线上或跨平台测试。纸面分页、独有页眉页脚、无障碍及无交互样本的点击测试不适用。
- 仅核验样本声明的编号颜色与段落缩进。DefaultOn 标记本身未显式声明粗体，JS 显粗、Go 常规，未独立确定段落标记默认值，未计入属性通过数。Go 生成章标题，JS 章首结构不同，未判作源稿运行。未穷举其他 toggle、复杂主题变换、边框冲突与所有表格条件组合。

## 复测

从 xpandoc 根目录运行，输出目录须全新。需要相邻 docx-js、probe/C03-样式.docx、Node 25.1+、Go、Python、Java、可解析的 Playwright 和 Chrome。EPUBCheck 5.3.0 使用 AGENTS.md 默认路径或 EPUBCHECK_JAR。

~~~sh
bash docs/epub-audit/oracle/styles.sh "tmp/styles-$(date +%s)"
(cd docx-js && node --test packages/sdk/test/*.test.mjs packages/writers/test/*.test.mjs)
(cd sites-docx && npm run typecheck && npm test && npm run build)
~~~

独立原稿测试 9、Lua WASM 探针 20、JS 样式 14、SDK 与 Writer 90 通过。CGO_ENABLED=0 go test . 通过。网站 4f19507、a9dd363 同步 Lua、SDK、清单、缓存标识和源码包，类型检查、测试、静态构建通过。SDK 打包提示忽略无副作用导入，CJS 构建有 import.meta 警告。未推送、部署或进行线上 WebMCP 验收。
