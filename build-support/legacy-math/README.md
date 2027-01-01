# 旧公式构建输入（含第二阶段 texmath 扩展）

Pandoc 基线为 3.13 / `30b135468435dc4fbccfc2694508fa8e3e9ddc33`；补丁序列为 `patches/0001` 至 `0007`。当前交付从独立的干净 3.13 工作树重放七个补丁构建；源码逐文件哈希记录在 `dist/source-build-manifest.json`，原有 3.11 工作区保留。

## 本机复现

```sh
cd /path/to/xpandoc
npm ci
source ~/.ghc-wasm/env
node scripts/build.mjs --check --upstream-dir=/path/to/pandoc-3.13
node scripts/build.mjs --upstream-dir=/path/to/pandoc-3.13 --output-dir=/tmp/xpandoc-rebuild
```

工具链：GHC-WASI `9.12.4.20260731`、Cabal `3.14.2.0`、Binaryen `132`。本次公式及网站验收使用 Node `25.1.0` 和 Wasmtime `48.0.1`。`build-lock.json` 是锁定入口。

构建器生成临时 Cabal project，使用本目录的模板、freeze 和六个已有 WASI 兼容依赖归档及本地修补的 texmath 归档；不覆盖 `upstream/cabal.project`，不切换分支或提交。编译过程使用 `--offline`，比对已解析包的源包与 Cabal revision 哈希。首次使用的新机器需预先准备对应 GHC-WASI、原生 alex/happy、Cabal 索引及其余依赖缓存；缺失会明确失败，不承诺空机器断网安装。

编译结束用 `wasm-opt -Oz --disable-compact-imports`，写入 `pandoc.wasm`、同内容的 `pandoc-opt.wasm`、未优化对照与清单。提交源码、升级依赖、改补丁后需重新构建及记录清单，不能只手工改 WASM 哈希。

第一阶段曾完成相同源码、相同工具链的独立重建并得到相同字节。第二阶段的构建和补丁重放证据见最新验收报告；不将第一阶段的 WASM 哈希当作当前产物，也不声明跨机器可复现性。

## 输入文件

- `cabal.project.in`：独立项目模板。
- `cabal.project.freeze`：解析后的版本、flag 与索引时间。
- `dependency-plan.json`：本次依赖图，包含包归档与 Cabal revision 哈希；其中绝对缓存路径仅为本次机器的记录。
- `source-archives.json` / `sources/`：WASI 兼容依赖和 texmath 的本地归档及 SHA-256。原有六个归档不变；新增 texmath 原始归档与修补归档，均保留 GPL 许可证。
- `preview-dependencies.json`：WMF/EMF npm 发行包来源、版本、tarball SHA-256、npm integrity、关键 JS/WASM/映射表哈希。

`emf-to-png 0.2.1` 随包二进制已锁定，但上游构建时 `git clone --depth=1 libemf2svg` 未固定 commit，因此本期不声明已从确定的 libemf2svg 源码复现其 WASM。许可证快照仅作来源材料，不冒充二进制的精确源码修订。说明见 `licenses/legacy-math/README.md`。

## texmath 的窄补丁与来源

- 原版：Hackage `texmath-0.13.3.3`，原始 tar.gz SHA-256 为 `844015c5c6b5725fb2a39e4258923a40934c440692030d04b76f2a54fb8248dd`。
- `texmath-0.13.3.3-legacy-math.patch` 修改 `Types.hs`、`Shared.hs`、`Writers/MathML.hs`、`Writers/TeX.hs` 与 `Writers/Pandoc.hs`；增加所需表达、MathML 与 LaTeX 输出和明确拒绝普通行内降级。未修改 TeX/OMML Reader，也不让它们产生新构造器。
- `sources/texmath-0.13.3.3-original.tar.gz` 保存原版；在其展开目录执行 `git apply ../texmath-0.13.3.3-legacy-math.patch` 后，文件内容应与 `sources/texmath-0.13.3.3-legacy-math.tar.gz` 完全相同。使用补丁文件的实际绝对路径即可避免目录歧义。
- 打包按路径排序，tar 时间戳为 0、uid/gid 为 0、普通文件模式为 0644，gzip 时间戳为 0 且不存文件名。生产构建读取修补归档，不依赖本机临时解压目录。
- `build-lock.json` 分别记录原包、补丁和修补归档的哈希；`scripts/build.mjs` 核对补丁和归档字节，Cabal 依赖图继续核对包来源。扩展构造器在 DOCX Reader 内输出 MathML 和 LaTeX，不进入 Pandoc 的通用 `Math` 节点。

格式依据：[WIRIS MTEF v5](https://docs.wiris.com/en_US/mathtype-mtef-v5-mathtype-40-and-later)、[MathML 多组上下标](https://www.w3.org/TR/MathML/mathml.html#presm.mmultiscripts)。旧空格编码参考 [LibreOffice MathType 读写器](https://github.com/LibreOffice/core/blob/22ff0b69813dc0358de5d6280ac3ef30cbd3a25b/starmath/source/mathtype.cxx)，并与保留的 v3/v5 二进制和预期 XML 对照；矩阵线型、箭头变体、修饰符按 WIRIS 记录定义解码。

`0007` 为成功解析的 MTEF 生成 `<semantics>` 与 `application/x-tex` 注释。显示 MathML 和 LaTeX 来自同一组 `Exp`；编译验证 LaTeX 时所需宏包见 [公式说明](../../docs/legacy-math.md#latex-注释)。

## Pandoc 3.13 迁移（2026-11-05）

texmath 依赖升级为 0.13.3.3；原有四个扩展模块保留，TeX writer 的 import 上下文按上游变化迁移；补齐新版 Shared.mapExpChildren 对多组上下标、水平删除线、成对箭头和带边线矩阵四种扩展类型的递归遍历，防止生成 LaTeX 时发生非穷尽匹配。旧 0.13.2.2 归档保留作历史参考，不再是当前构建输入。依赖索引冻结到 2026-11-05T05:55:59Z；官方对照 WASM 为 3.13，并单独存放，不替换增强构建。
