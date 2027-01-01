# 本地修复和双引擎验证

起点为 xpandoc e23aad3、docx-js 2583c6a、sites-docx 27a0dd2。主仓库原有 AGENTS.md 修改、未跟踪的 standalone/README.md 与其他草稿均不纳入本轮。Go 更新使用已跟踪的 [extensions.md](../../go-wazero/standalone/extensions.md)。两个可回流流程文件在主目录缺失，参考了本机 eval-output/reflow-fixes 下的 accepted/archive 副本。未发布、未推送。

## 实现和回归

| 问题及原因 | docx-js | xpandoc，含 Go、Lua | 针对性检查 |
|---|---|---|---|
| 直接隐藏运行仍生成可读图片 | 5a96df6，ooxml-reader/body-reader 跳过绘图 | af4d555，临时 reader 输入删除直接隐藏绘图 | AX18/19，反向检查 vanish=0 |
| 描述缺失时取内部名称，标题重复，装饰扩展未消费 | 8431024，图片实例保存标题与描述，避免写入复用媒体 | 9f34800，在 WASM 前规范化 docPr，保留有效描述 | AX01–13、AX20 |
| 图表 SVG 只有画面，外层名称覆盖内部 | aec64bf，chart-renderer 加入 title/desc，serializer 去冗余包装 | 932c345，filters/lib/chart.lua 从系列、坐标轴缓存生成说明。网站 29b2a2b 同步 | [chart_test](chart_test.py) 及原工作表与几何专项 |
| 组织图与画布仅有视觉关系 | e886e8d，drawing-xml、relations、svg-renderer | 6fb02e0，forms、graph、relations、clean，生成节点关系并在清理阶段通过 DOM 写入 | [graph_test](graph_test.py)，有向边、角色及兄弟次序 |
| 超链接内部的图片改变图形处理遍历顺序，表格错误继承旋转 | e2cf59f，IR 与 picture meta 关联实例 ID | 未复现 | AX16/17 同媒体不同变换 |
| 包级声明遗漏或过度承诺 | db7c013，epub-writer 依成书资源声明 | 55deac5，standalone/accessibility.js 在校验前用 OPF DOM 移除无依据默认声明 | [metadata_test](metadata_test.py) 和 Go TestDiscovery |
| 旧公式预览双层无名图像 | 2155379，metafile-renderer 标识预览，serializer 移除重复 role | 已有原公式预览名称 | 无名预览 18 条 Ace 指控清除，仍有 2 条预期失败 |
| 未知描述与装饰混同 | 32faa67 | 87bb5f5 | AX05/06 明示缺失，AX07/08 仍为 emptyAlt |
| 可滚动矩阵不能键盘聚焦 | 707ab66，render-core | 23843a3，clean.js | 给现有 HTML 包装加 tabindex，保留 MathML 导航。Chrome 键盘与真实滚轮分别测 |
| 外部 SVG 名称留在资源内部，宿主 img 丢失 | 3c1ba5b，读取清理后资源的直接语义 | b6dac83，按关系读取清理后的 SVG | [svg_test](svg_test.py) 含脚注、尾注与 PNG 备选 |
| 既有可见文本比较器把 SVG desc 计入正文 | 720ed86，仅对 SVG 子树区分 desc 和可见 text | 无需修改 | 保留原 C09 黄金文本断言，单加可见文本回归，独立审计仍逐字验证 desc |

[JS 集成回归](../../../docx-js/packages/sdk/test/picture.test.mjs) · [Go 输入处理](../../go-wazero/standalone/forms.js) · [Go SVG 清理](../../go-wazero/standalone/clean.js) · [Lua 图表](../../../filters/lib/chart.lua) · [JS 图表](../../../docx-js/packages/rich-objects/src/charts/chart-renderer.ts) · [JS 图形](../../../docx-js/packages/rich-objects/src/drawings/relations.ts) · [JS 输出](../../../docx-js/packages/writers/src/shared/serializer.ts)

## 代码、树与视觉

下表按实际产物摘取相关属性，省略宽高和资源路径。完整差异见 [JS](after/comparison/word-js-ch001.xhtml.diff)、[Go](after/comparison/word-go-ch001.xhtml.diff)、[全部](after/comparison/)。

| 锚点 | JS 之前 | Go 之前 | 两端之后 | Chrome 结果 |
|---|---|---|---|---|
| AX02 | `alt="Picture 2" title="路线总览"` | `alt="" title="路线总览"` | `alt="路线总览"` | 名称分别从 Picture 2 和空值变为路线总览 |
| AX03 | `alt="入口位于北侧" title="入口图"` | 同左 | 保持 | image，名称为入口位于北侧，描述为入口图 |
| AX04 | `alt="出口" title="出口"` | 同左 | `alt="出口"` | 不再有同文 description |
| AX07 | `alt="Picture 7"` | `alt=""` | `alt=""` | ignored，emptyAlt，视觉框非零 |
| AX08 | `alt="冲突装饰"` | 同左 | `alt=""` | 冲突保留在原稿诊断 |
| AX18 | `alt="隐藏测试词"` | 同左 | 该图不输出 | 对应主文档锚点仍存在 |
| AX20 | `alt="Picture 20"` | `alt=""` | `alt="子级描述"` | 来源为 pic:cNvPr |

[图片 JS 前](before/screenshots/word-js-1-390.png) · [后](after/screenshots/word-js-1-390.png) · [图片 Go 前](before/screenshots/word-go-1-390.png) · [后](after/screenshots/word-go-1-390.png) · [回路 Go 前](before/screenshots/loop-go-1-390.png) · [后](after/screenshots/loop-go-1-390.png) · [JS 图表 200%](after/screenshots/C09-图表-js-1-320.png) · [预览图](after/screenshots/fallbacks-js-1-390.png)

图表原先缺少结构化的 SVG 说明。修复后首图的可访问名称为“各地区季度销售额（万元）”，说明包含“华东, 第一季度 = 120”等配对。回路图名称为“流程连接”，说明包括“修订 指向 校验”。组织图说明为“总部 的助理是 助理；总部 下设 研发；总部 下设 运营；研发 下设 测试”。关系说明为中文，类别、方位使用源代码值，未进行其他语言本地化。

## 运行与验证边界

WASM SHA-256 为 `73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351`，dist/manifest.json 文件 SHA-256 为 `59b1e0ae1606132718c90d8fe9bac69edc1d6220e8a868230a99de911eab49f3`。Haskell 无改动。Go 仍使用 CGO_ENABLED=0、wazero、内嵌 goja，不需要外部 JS 进程。构建时使用 Node，浏览器仅用于验收。不同提交状态的 Go 构建文件哈希分别保留，不能用同一 WASM 哈希代替。增补基线重建使用当前网站的运行库与锁定 WASM，原始 Lua 来自起始版本。

[网站测试、类型和生产构建日志](reports/site.log) · [JS 144 项](reports/sdk.log) · [Go](reports/go.log) · [重跑记录](reports/retest.log) · [重跑摘要](reports/retest-summary.json) · [图表](reports/chart.log) · [关系](reports/relations.log) · [数学滚轮](reports/math-visual.log)

新版源码用 sync-engine.py 核对 3022 个归档文件，只有 Lua、清单、运行标识、对应源码和来源记录产生版本差异。没有改变线上运行状态。保留后的 EPUB 用最终功能代码生成。单独的一键重跑在后续 Oracle 提交环境重新构建，统计相同。关系专项 82 条、1320 个绘图视图记录（其中 6 个透明项单列）、378 个放大标签。数学专项另含 Wide 和 Complex，1962 个布局检查、185 次滚轮测试，未标出异常。统计不与基础 11 稿相加。

## 未闭合与优先级

1. 优先处理 36 个焦点问题并验证实际键盘横滚。临时 EPUB 上将 tabindex 直接放在 MathML 根会触发 EPUBCheck RSC-005，故本次只改已有 HTML 矩阵包装。3 个脚注角色需结合原列表及返回链接测试。130 个对比度项逐段定位，但未逐一判断属于 Word 原色、阅读器主题还是转换引入。
2. 用 VoiceOver 和实际 EPUB 阅读器检查 AX14/15 同文、图表长说明、数学导航、回路、空图链接。未自动去除邻文或图注。没有证明所有浏览器都会折叠 role=img 的子文本。空链接、重复节点、子组独立替代、多层 IDREF、无缓存、仅预览 SmartArt 及复杂编辑器差异缺少独立样本。
3. 扩展列表和文本框内图片、样式继承隐藏与取消隐藏、VML 原生替代属性优先级、多个兼容 Choice、重复 ID 图形和未知语言。当前原稿扫描记录所有分支，并非通用 Word 兼容性解析器。没有完整实现任意原稿属性继承、所有 CSS 生成内容或对任意输入的自动无障碍认证。
4. 局部名称状态与可发现性结论不能证明全书适合屏幕阅读器。无证据时保留缺失和人工审核状态，暂不生成符合性声明。

网站最终复核通过。4 个 WASM 分片按清单顺序拼接后与锁定哈希相同，27 个清单资源逐文件匹配。源码压缩包哈希与来源记录相同，解包 3022 个文件与本地对应文件逐字节相同。缓存 bundleId 为 `67e7fddf86407e78`。
