# 08 开发方案与来源

1. 从 [Grid 既有样本](../oracle/grid_sample.py) 和 [独立构造器](../oracle/tables_sample.py) 生成两份测试包。Python 3.10.4、Pillow 9.3.0，固定 ZIP 时间。均为纯程序合成，未使用 Word、用户原稿、宏、外部数据或在线服务。复建时传入一个现有空目录。
2. [Grid.docx](Grid.docx) 的 SHA-256 为 `251c49a8204fad6217b5bdc69f0afc0cb9ef36ec667eeca7d088497ffeb360af`。[Wide.docx](Wide.docx) 为 `445443c2df85d354a0e88afdc439c8724fb22c71c334cfde83250da31e490f15`。后者 12 列、11520 twip 宽、负缩进 720 twip，含两层表头、跨组纵横合并、50 位连续数字、缺格、真空格、嵌套表、160 × 80 PNG 和 OMML 分式。
3. 从 word/document.xml、styles.xml、document.xml.rels 取值。[word.py](../oracle/word.py) 与 [table.py](../oracle/table.py) 计算条件和物理边段，复用 [grid_verify.py](../oracle/grid_verify.py) 的单元格与边段路径，保留旧全量固定计数。[专项校验](../oracle/tables_audit.py) 从 OPF spine 定位章节，按表序、直接行和被 rowspan 占用的列重建 HTML，父格不吞入内表正文。图片根据 r:embed 和 XHTML src 比较原始字节摘要，核对分子分母。仅适用于这两份合成稿的单章节结构。
4. 保存基线后依次修复双端局部滚动和 JS 默认灰边。每步同输入重新转换并检查，执行 [Chrome 测量](../oracle/tables_view.cjs)。[差分程序](../oracle/tables_diff.py) 在相邻标签间加换行后比较章节和样式，记录同条件截图变更区域。故障副本仅在临时目录使用。
5. 内核基线 9000b7b，Go 适配器 141c320。docx-js 基线 7581da7，滚动 7c16c74，边框 77f3a1f。sites-docx 保持 a9dd363。未改共享滤镜、站点或 WASM，未用原生 Pandoc。Go 设置 CGO_ENABLED=0，保留 goja、Lua、CSS 和原有安全预算，Node 仅用于构建、JS 转换和审计。Go 编译包含 Git 版本信息，不以不同 HEAD 下的二进制字节相等作为复测条件。
6. dist/manifest.json 文件 SHA-256 为 `59b1e0ae1606132718c90d8fe9bac69edc1d6220e8a868230a99de911eab49f3`。其 sha256 字段与 dist/pandoc.wasm 实测均为 `73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351`。EPUBCheck 5.3.0 JAR 为 `f7f96617c929371821609b88c8484d6dc9f24fe916499863c46094c5fb778a65`。
