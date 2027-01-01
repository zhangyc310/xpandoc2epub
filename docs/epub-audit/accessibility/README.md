# DOCX 图片替代文字与 EPUB 可访问语义

2026-12-28 · macOS ARM64 · Microsoft Word 16.118.1 · Chrome 159.0.8154.113 · Node 25.1.0 · Go 1.25.0

[修复记录和代码对照](changes.md) · [原稿](after/source.json) · [逐对象对照](after/audit.json) · [公式](after/math.json) · [对比目录](after/comparison/) · [复测入口](run.sh)

本轮用 11 份输入生成前后各 22 本 EPUB。可重复验证的是指定样本中图片名称、装饰、隐私、图表数据、组织层级、显式有向边和数学结构。仍有 213 条 Ace 发现，包含 166 条 serious。没有执行 VoiceOver 朗读，没有进行 WCAG 等级或整书符合性认证。

## 开发路径和证据

1. 用 [sample.py](sample.py) 从 C08 的图片片段构造 20 个位置，保留 ZIP，另由 Word 打开、另存、关闭该测试文档。Word 回存改变了显式空属性，故两稿分别测。在修改转换代码前用原始二进制产出第一批基线。后补 SVG 稿另从起始提交导出两端构建，复用锁定 WASM。记录见[原基线](before/summary.json)、[增补基线](before/svg-summary.json)、[最终批次](after/summary.json)。三个清单逐本给出输入、输出、Go 二进制、WASM 和检查器哈希。
2. [extract.py](extract.py) 从 ZIP 读取主文档、脚注、尾注及对应关系，保存对象 XPath、文段、下一段、祖先、分支、非可视属性、资源路径与 SHA-256、标题、描述、修订和直接隐藏状态。保留缺省与空字符串的原始差异。复用 oracle 的 drawing_audit、relation_audit、chart_audit、math_audit、mtef 和 locate，基准不依赖任何转换引擎。
3. 独立解析 container → OPF → manifest → spine，保留资源清单、元数据与摘要。解包到每本独立目录。对照 [before/packages.json](before/packages.json) 和 [after/packages.json](after/packages.json)。[rules.py](rules.py) 检查名称、ID、IDREF、SVG 片段引用、图文关联、泄漏、结构和未证实声明。[audit.py](audit.py) 用 AX 段落锚点、实例次序、资源摘要及链接匹配。C08 用左右文、原始位置、图层和媒体匹配。图表按原文顺序逐系列核验。公式按正文和注释故事、段落、表格、上下文和结构匹配。
4. [tree.cjs](tree.cjs) 用 Playwright 启动真实 Chrome，关闭页面脚本、拦截网络，按 spine 打开 XHTML，用 CDP DOM backendNodeId 关联完整 AX 树。完整树缺少的对象单独取 partial tree，保留 ignored 和原因。记录 name、description、role、父子、CSS、语言、框、焦点和键盘实测。名称计算以 Chrome 实际结果为准。主文件如 [Word JS](after/word-js.ax.json)、[Word Go](after/word-go.ax.json)、[回路](after/loop-go.ax.json)。没有把 DOM 属性值当作浏览器实测。
5. [evidence.py](evidence.py) 比较 XML、几何与像素，把 Ace 的文件、CSS、CFI、严重性与 Word 段落或公式位置、注释 ID、包元数据和代码区域关联。短文本反复出现时用整段定位。记录的是检查入口，代码区域不代表已证明的根因。全部规则与问题见[修复前](after/comparison/before-ace.json)、[修复后](after/comparison/after-ace.json)。未删除任何 Ace 指控。

## 输入与边界

| 输入 | 来源与实际覆盖 |
|---|---|
| [word.docx](fixtures/word.docx) | 程序辅助、Word 实际另存。AX01 描述，02 标题，03 二者不同，04 相同，05 缺失，06 原显式空，07 装饰，08 冲突，09 特殊字符与多语长文，10–12 同图不同义和异图同义，13 链接，14 图题，15 邻文，16 旋转翻转，17 单元格，18 隐藏，19 删除，20 子属性。锚点和文字为测试数据，未验证图片与作者文字在现实中相符。 |
| [boundary.docx](fixtures/boundary.docx) | 纯构造，回存前版本。AX06 有 descr=""。不把它当作 Word 原生创建。 |
| [svg.docx](fixtures/svg.docx) | [程序构造](svg_sample.py)，以回存包为基础，未再用 Word 保存。四张外部 SVG 均有 PNG 兼容图，覆盖作者优先、title/desc、ARIA、无名称、跨文件相同 ID。另有脚注和尾注图片。 |
| [graph](../relations/graph.docx)、[loop](../relations/loop.docx) | 既有 Word 回存，组织图、画布分支汇合和反馈。两稿各含一个 VML Fallback，保留在原始清单，按已支持 Choice 计一次。 |
| probe/C08、C09、C13 | 项目既有测试稿。图形、VML、组合、文本框与锚点，7 张图表及 Excel，18 条 OMML。沿用本机 probe，不把未跟踪原件纳入提交。 |
| sites-docx/tests/fixtures/legacy-math | 既有 structures、fallbacks 受控样本，public-samples 是有来源的 37 条公开 MathType 公式。降级稿 9 预览、2 明确失败。 |

新稿 SHA-256 见 [清单](fixtures/SHA256SUMS)。本轮没有纯 Word 从空白页原生创建的新稿。原始扫描 204 个 drawing、pict、object 或 oMath 元素，包括 2 个备用分支、4 个隐藏或删除实例和 C13 的额外 pict。按专项口径每端有 108 个图片与绘图定位记录（含排除项）及 93 个公式记录。不能用 204 减 EPUB 标签数推算丢失。

## 属性映射与判定

| Word 来源 | 输出及实际规则 | 证据与限制 |
|---|---|---|
| wp:docPr id、name、pic:cNvPr name、r:embed | id 和关系用于定位。内部名、文件名不能充当替代文字 | 资源去重不合并实例。JS 用唯一 docPr ID 定位变换，缺失或重复 ID 保留旧顺序回退 |
| docPr descr、cNvPr descr、docPr title、cNvPr title | 按上述顺序取非空文字作为 img alt。不同标题保留为 title，同文只保留一次 | AX03 名称和描述分开。优先级为本项目策略，未证明所有 Office 版本同样处理冲突 |
| adec:decorative | 本稿确认命名空间 http://schemas.microsoft.com/office/drawing/2017/decorative、val=1。空 alt、无 title，保留图像 | Chrome AX 忽略。与描述冲突时装饰优先并诊断，冲突不计原稿合格 |
| 缺失、空字符串 | 输出“图片（原稿未提供替代文字）”的状态提示，保留可发现性，记录缺失 | 该状态不计有效替代。无图像识别。提示暂为中文 |
| 超链接、邻文、图注 | 保留 href、链接名及可见原文，显式 figcaption 重复告警 | AX14、15 有相邻同文，标为 manual。未自动删除作者文字，未验证朗读去重 |
| 直接 w:vanish、w:del | 本稿排除相应绘图及描述，保留可见锚点 | 不能推断所有继承隐藏、批注、用户属性或隐藏媒体都完成脱敏 |
| asvg:svgBlip、PNG、title、desc、ARIA | 保留清理后外部 SVG。Word 文字优先，缺失时按根级标签、可解析直接 title/desc 生成外层名称 | 不展开任意多级引用。无可靠来源只提示缺失。跨文件 ID 不互相冲突 |
| 组合、VML、文本框、艺术字 | 保留已有 SVG、图片层与 HTML 文本框 | C08 每端 51 个位置，54 层含 11 个文本框。定位通过不证明全部子对象都有合适名称 |
| SmartArt pt、parOf、srcOrd、asst，画布 stCxn/endCxn、箭头 | SVG role=img、title 和 desc 描述有向关系与同级顺序。画布可表达回路 | 仅处理可靠的有名且可区分节点。Go 按可见标签全集唯一匹配。多重同名、仅缓存、无向边、混合组仍需复核 |
| chart XML、Excel、series、axis、legend | SVG 标题加按图种、轴位置及轴题、系列、类别和值排列的说明 | 实测 7 张。源值与工作表独立比对。没有推断趋势，无独立 HTML 数据表。图例按系列对应，未证明任意颜色和单位格式 |
| OMML、OLE、MTEF、注释 | 优先原生 MathML，保留结构和 TeX 注释，滚动矩阵外层可聚焦。预览仅标识“原公式预览” | 预览名称说明状态，不能还原数学导航。空矩阵按行列结构判定。实际朗读未测 |
| OPF | textual，有图时 visual，有数学时 MathML，目录 tableOfContents，风险 unknown | 未补无证据的 sufficient、summary、符合性声明。未主张全书替代文字完整 |

## 核对结果

- 每份普通图片稿 20 个实例，排除隐藏与删除各 1 个，18 个可见。14 个有非冲突标签、2 个未知、1 个纯装饰、1 个冲突。覆盖率按非装饰 14/16，按全部可见 14/18。每端每稿 Chrome 有效名称 12/14 → 14/14。纯装饰 AX07 两端修复后均忽略，冲突 AX08 两端也忽略。SVG 专稿 5 个有依据名称由每端 3/5 → 5/5，另 1 个无来源。三稿合计有效名称每端 27/33 → 33/33，含回存前后相关输入，不代表独立文档总体。
- 三稿修复后核心断言中，无对象遗漏、错图、描述丢失、标题重复、隐藏哨兵泄漏或链接失名。两份相关稿每端各有 2 处邻文同文需人工确认。C08 无法可靠还原的图形名称不纳入这个分母。原始问题见 [before/audit.json](before/audit.json)，[after/audit.json](after/audit.json) 中 issues 只统计已编码规则，不含 Ace 和人工项。
- 每端 82 个结构化 math，全部有 MathMLMath 角色。两端 93 组源语义比对符合样本预期（含 9 预览、2 失败）。公开第 34 条为 8×8 空矩阵。没有把空格子当作结构丢失，也没有把预览算进 82。JS 共 61 img、45 内联 svg；Go 共 70 img、36 内联 svg。差异包括 9 个公式预览的承载方式。每端 85 个 AX image，13 个 SvgRoot。
- EPUBCheck 5.3.0 前后各 22 本，退出值 0、messages 空。JAR SHA-256 为 f7f96617c929371821609b88c8484d6dc9f24fe916499863c46094c5fb778a65。Ace 1.4.6 总计 264 → 213。颜色对比 130 → 130，滚动区域焦点 47 → 36，预览两类无名问题 18 → 0，脚注角色 3 → 3。元数据 66 → 44，余下 summary、accessModeSufficient 各 22。未把工具建议等同于不符合标准。每本原始报告为 before 或 after 下对应 .json 与 .ace/report.json。
- [故障注入](after/negative.json) 在两端各复制 24 次，覆盖 23 类，隐藏和删除分测。48/48 检出，漏检 0，配对阴性对照 0 报警。只证明列出的变体，非普遍误报率。旧有图表、绘图和公式专项另计。
- 两阶段各 288 个含图或数学的 spine 页面设置，320、390、768 px × 100、125、150、200%。字号用独立样式表覆盖，避免在 span 写 style 改变原 CSS 选择器。无未解释的视口越界、坏图或 SVG 标签超出根框。各有 12 次局部横滚两端可达。390 px 下 3 个确有溢出的可聚焦公式容器均响应右方向键，从 0 到 40 px。两份图片稿链接可聚焦，未访问外站。
- [32 对截图](after/comparison/pixels.json) 中 26 对像素相同。4 对 Word 图因删除隐藏图和恢复表格图片角度改变。2 对 structures 的 320 px 图有小范围像素差异，测得框和页高一致，未证明原因。[几何与代码](after/comparison/changes.json) 单列包装节点变化和实际内容框变化。配套专项检查详见 [reports](reports/)。
- VoiceOver 未执行，未改变系统辅助功能状态。Chrome AX、键盘、滚轮、EPUBCheck、Ace 各自独立，不证明实体阅读器朗读结果。

## 复测

从 xpandoc 根目录使用本机目录。输出路径必须全新，脚本会重建两个本地转换器，不发布。工具放在项目依赖之外。需要 Chrome、Playwright、Java、Go 1.25、Node 25.1、Python 3.10+、Pillow、lxml、olefile 0.47、两个子仓库依赖和本机 probe 原稿。若临时工具已清理，可用独立目录安装 `npm install --prefix /tmp/xpan-ace25 @daisy/ace@1.4.6` 与 `/usr/local/bin/python3 -m pip install --target /tmp/xpaole olefile==0.47`。

```bash
export PATH="$HOME/.nvm/versions/node/v25.1.0/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"
export PYTHONPATH="/tmp/xpaole${PYTHONPATH:+:$PYTHONPATH}"
export ACE=/tmp/xpan-ace25/node_modules/.bin/ace
bash docs/epub-audit/accessibility/run.sh "$(mktemp -d)/audit"
```

默认追加 chart、relations、math-visual 三套专项。FULL=0 仅运行本轮无障碍审计。脚本不自动重做 Word 保存、不改基线、不打开 VoiceOver。verify.py 以明确样本数量和已知 Ace 债项为回归上限，遇到新增规则或超限失败。网站独立测试见 [site.log](reports/site.log)。

## 判定依据

正式推荐采用 [EPUB Accessibility 1.1](https://www.w3.org/TR/epub-a11y-11/)、[EPUB 3.3](https://www.w3.org/TR/epub-33/)、[WCAG 2.2](https://www.w3.org/TR/WCAG22/) 的非文本内容、关系、阅读顺序、名称与键盘条款，以及 [AccName 1.1](https://www.w3.org/TR/accname-1.1/) 的名称与描述计算。辅助核对 [AccName 1.2](https://www.w3.org/TR/accname-1.2/)、[HTML-AAM](https://www.w3.org/TR/html-aam-1.0/)、[SVG-AAM](https://www.w3.org/TR/svg-aam-1.0/) 工作草案和 [MathML Core](https://www.w3.org/TR/mathml-core/) 候选推荐。草案不作为已通过的认证标准。参考 [HTML 中的 ARIA](https://www.w3.org/TR/html-aria/) 检查原生语义冲突。
