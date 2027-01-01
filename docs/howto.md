# 操作说明：升级、编译、CLI、测试、网页

本文面向以后要升 Pandoc、重打补丁、用命令行转换/测试，或把结果接到网页上的人。  
验收引擎始终是 **本仓库 `dist/pandoc.wasm` + 本机 Wasmtime**，不要把 PATH 上的原生 `pandoc` 当成 WASM 结果。

当前锁定（以 `dist/manifest.json` / `build-lock.json` 为准）：

| 项 | 值 |
| --- | --- |
| 上游 | Pandoc **3.13**，`30b135468435dc4fbccfc2694508fa8e3e9ddc33` |
| 补丁 | `patches/series`：0001–0016 |
| 门禁 WASM | `dist/pandoc.wasm`（`docx_style_data` + `wasm-opt -Oz --disable-compact-imports`） |
| 运行时 | Wasmtime **48.0.1** |
| 官方未打补丁对照 | `dist/pandoc-official-3.13.wasm`（preserve 必须退出 3） |

原样式测试目录的通用视觉项仍标 `not-evaluated`；旧公式第一阶段另外完成浏览器与 Calibre 检查，见 [公式验收报告](legacy-math-test-report.md)。

---

## 1. 以后升级：如何检查补丁、应用补丁并编译

生产流程只有一种：**新开干净上游工作树，按 `patches/series` 顺序重放。**  
禁止：在已打补丁的树上再 `git apply` 同一批补丁；禁止 `git apply -3` / 自动 resolve 后假装 series 已过。

### 1.1 检查补丁能不能打到候选版本

把 `<TAG>` 换成候选（例如将来的 `3.12`）。先在**当前锁定的 3.13** 上确认 series 仍能干净重放（UP-01），再对候选做四象限（UP-04 的精神：上游变化和本项目补丁要分开看）。

```bash
cd /path/to/xpandoc

# 当前锁定基线仍应能重放（脏树 / 已打过会失败）
scripts/apply-patches.sh          # 默认打到 ./upstream
# 或：scripts/apply-patches.sh /path/to/clean-3.13-worktree

# 取候选 tag（不要用 main/latest 当锁定基线）
git -C upstream fetch origin tag <TAG>
git -C upstream worktree add --detach /tmp/pandoc-<TAG> <TAG>

# 按 series 逐张 --check，失败就停，记下是哪一张
while IFS= read -r p; do
  case "$p" in ''|\#*) continue ;; esac
  echo "=== $p ==="
  git -C /tmp/pandoc-<TAG> apply --check "$PWD/patches/$p" || break
  git -C /tmp/pandoc-<TAG> apply "$PWD/patches/$p" || break
done < patches/series

git -C upstream worktree remove --force /tmp/pandoc-<TAG>
```

解读：

- **某张 `apply --check` 失败**：这是升级成本，不是可以忽略的警告。要改补丁、缩小补丁，或放弃该候选。链接 / 公式 / 编号的结构差异尤其不能静默豁免。
- **3.10 上 0002 已经不能打**（Parse.hs 上下文变了）：这是已知事实，不要为了“能打上”去三路合并。
- 候选全部能打：把 `scripts/apply-patches.sh` 里的 `EXPECTED_SHA` 改成候选完整 commit，再在**新的干净 worktree** 上跑一次 `apply-patches.sh`（它会 `git am`，失败则 `git am --abort`）。

`scripts/apply-patches.sh` 在脏树、已存在 `StyleData.hs` / `Ext_docx_style_data`、或 HEAD 不是锁定 3.13（及其后代）时会拒绝执行。

### 1.2 应用补丁（干净 3.13 或已改 SHA 的新基线）

```bash
# 推荐
scripts/apply-patches.sh /tmp/pandoc-clean

# 等价手工（不要加 --3way）
cd /tmp/pandoc-clean
git rev-parse HEAD    # 必须等于锁定 commit
git status --porcelain
git am --reject --committer-date-is-author-date \
  /path/to/xpandoc/patches/0001-docx-style-extension.patch \
  /path/to/xpandoc/patches/0002-docx-source-capture.patch \
  /path/to/xpandoc/patches/0003-docx-source-tests.patch \
  /path/to/xpandoc/patches/0004-docx-prefix-independent-namespaces.patch \
  /path/to/xpandoc/patches/0005-docx-pstyle-missing-parent.patch \
  /path/to/xpandoc/patches/0006-docx-legacy-math.patch
```

补丁职责见 [patches/README.md](../patches/README.md)。Reader **不得**输出 CSS / em / rem；相对字号只在 Lua 插件里做。

### 1.3 编译

本机需要：GHC-WASI（`source ~/.ghc-wasm/env`）、**原生** `alex`/`happy` 在 PATH 最前（不要用 wasm 编出来的）、Wasmtime 48.0.1、binaryen 的 `wasm-opt`。

原生 CLI（调试采集，**不是** WASM 验收）：

```bash
cd upstream
# 解析相关改动必须 --disable-optimization，否则测试二进制可能链到旧 .o
cabal build pandoc-cli --disable-optimization
cabal test test-pandoc --disable-optimization --test-options='--pattern=Docx style data'
```

`npm run build` 优先使用当前 PATH 中的 GHC-WASI。找不到 `wasm32-wasi-ghc` 时，构建子进程会加载本机的 `~/.ghc-wasm/env`，不会修改终端配置。直接调用 `node scripts/build.mjs` 或 `c11-update.py build` 时仍需预先加载环境。构建使用独立冻结配置，保留原有 `cabal.project`。

```bash
cd /path/to/xpandoc
npm ci  # 首次安装依赖
npm run build -- --check
npm run build
# 或先写到单独目录以便比较
npm run build -- --output-dir=/tmp/xpandoc-rebuilt
```

构建器检查工具链与依赖哈希，离线编译当前源码，经 `wasm-opt -Oz --disable-compact-imports` 优化后写入 WASM、`manifest.json` 和逐文件哈希清单。首次使用需要准备锁定的 GHC-WASI 与 Cabal 依赖缓存；离线模式不会自动联网补齐缺失缓存。冻结配置及说明见 [build-support/legacy-math](../build-support/legacy-math/README.md)。

3.13 升级在独立的干净上游 worktree 重放七个补丁后构建。用 `--upstream-dir=/absolute/path/pandoc-3.13` 指定源码，必要时用 `--build-dir=/absolute/path/build` 指定构建缓存。构建器拒绝不属于锁定基线的旧源码；原有 3.11 工作区保持不变。`source-build-manifest.json` 记录实际源码逐文件哈希。

哈希变了就要重采性能基线：

```bash
node scripts/capture-perf-baseline.mjs
```

最后跑第 3 节的全量测试。不要用未改 manifest 的 wasm 去“先看一眼”再声称验收通过。

---

## 2. 如何用 CLI 转换

包装器：`packages/cli/pandoc-plus.mjs`（`npx` / `node` 直接跑即可，先用 `npm ci` 安装锁定的本地 WMF/EMF 转换依赖）。  
底层：`packages/wasm-runner/pandoc-wasm-run.mjs`（只认 `--wasm` 或 `dist/manifest.json`）。

```bash
cd /path/to/xpandoc

# 增强关闭：DOCX → HTML / EPUB / JSON（不跑样式插件）
node packages/cli/pandoc-plus.mjs tests/fixtures/minimal/hello.docx -o /tmp/hello.html
node packages/cli/pandoc-plus.mjs tests/fixtures/minimal/hello.docx -o /tmp/hello.epub

# 增强打开（需门禁 wasm 含 docx_style_data）
node packages/cli/pandoc-plus.mjs \
  --preserve-font --preserve-color --preserve-font-size --preserve-highlight \
  --profile=academic \
  tests/fixtures/REG-01/heading1-heading2-body-custom.docx \
  -o /tmp/reg01.html

# 同时写出 source.json / normalized.json / styles.css / diagnostics.json
node packages/cli/pandoc-plus.mjs \
  --preserve-font --preserve-color --preserve-font-size \
  --report=/tmp/reg01-report \
  tests/fixtures/SIZE-02/sz-24-base-10.docx \
  -o /tmp/size02.html

# 官方未打补丁引擎 + preserve → 必须退出 3，不得写出“看起来成功但没样式”的文件
node packages/cli/pandoc-plus.mjs \
  --preserve-font --wasm dist/pandoc-official-3.13.wasm \
  tests/fixtures/minimal/hello.docx -o /tmp/must-not-exist.html
```

常用选项：

| 选项 | 作用 |
| --- | --- |
| `--preserve-font` / `--docx-font` | 保留源字体名（CSS `font-family`，不嵌入字体文件） |
| `--preserve-color` / `--docx-color` | 保留颜色 |
| `--preserve-font-size` / `--docx-size` | 保留字号，由 Filter 变成 rem/em |
| `--docx-size-mode=relative\|absolute\|off` | 相对 / 绝对 / 关掉字号策略 |
| `--docx-scale-profile=root-rem\|container-em` | 相对字号坐标系 |
| `--docx-base-size=12pt` 或 `auto` | 正文基准 |
| `--field-page-mode=reflow\|preserve` | 域与引用页码展示：默认 `reflow`（隐藏 TOC `\z` 页码、INDEX 改为 `[1],[2]` 跳转、标注 `MERGEFIELD`/`PAGE` 快照）；`preserve` 保留原稿页码与点前导符，详见 [域与引用展示规范](docx-fields-and-references.md) |
| `--profile=academic\|web\|epub` | YAML，CLI 覆盖 profile |
| `--report=DIR` | 转换 bundle |
| `--strict` | 请求的属性无法准确处理则失败 |
| `--wasm=PATH` | 显式引擎；仍须能通过握手/hash 规则 |

退出码：[docs/exit-codes.md](exit-codes.md)。增强流水线是三阶段：DOCX→source JSON → Lua → HTML/EPUB，见 [docs/pipeline.md](pipeline.md)。

直接调 Wasmtime（参数顺序不能错：运行时旗标在 wasm **之前**，程序参数在 `--` **之后**）：

```bash
node packages/wasm-runner/pandoc-wasm-run.mjs -- --version
node packages/wasm-runner/pandoc-wasm-run.mjs --dir /tmp/job -- \
  in.docx -f docx+docx_style_data -t json -o out.json
```

错误示范：`wasmtime run pandoc.wasm -- --version` 会把 `--version` 当成文件名。

---

## 3. 如何用 CLI 自动化测试

```bash
cd /path/to/xpandoc

# 全量 140 条 P0（正式门禁）
node scripts/test.mjs --engine=wasm --suite=all

# 子集
node scripts/test.mjs --engine=wasm --suite=unit          # CAP/ST/FONT/SIZE/COLOR
node scripts/test.mjs --engine=wasm --suite=regression    # REG
node scripts/test.mjs --engine=wasm --suite=epub          # OUT
node scripts/test.mjs --engine=wasm --suite=wasm
node scripts/test.mjs --engine=wasm --suite=security
node scripts/test.mjs --engine=wasm --suite=performance
node scripts/test.mjs --engine=wasm --suite=upstream

# 单条或多条
node scripts/test.mjs --engine=wasm --id=SIZE-02,WASM-09,UP-04

# 仅当「允许 not-run 且零失败」时把退出码改成 0（失败仍是 8）
node scripts/test.mjs --engine=wasm --suite=all --allow-not-run
```

其它：

```bash
node tests/unit/run-lua-probes.mjs          # Lua 探针，不把目录条目标成 passed
node scripts/runtime-probe.mjs --engine=wasm
node scripts/test-corpus.mjs                # 无 --input-dir → not-run，非 0
node scripts/test-corpus.mjs --input-dir=/abs/path/to/docx-dir
node scripts/capture-perf-baseline.mjs      # 哈希/机器变了才重采
```

报告：`test-results/last-report.json`。`not-run` **不是**通过。`visualRendering` 必须是 `not-evaluated`。退出码 8 = 有失败，或全套仍有 not-run。

Haskell 采集测试见 §1.3，必须 `--disable-optimization`。

---

## 4. 如何集成到网页

两件不同的事，不要混：

1. **本仓库的验收引擎** = Node + Wasmtime + `dist/pandoc.wasm`（第 2、3 节）。  
2. **mindmap5.3 Reader** = 浏览器 Worker + `vendor/pandoc-wasm/`（当前是官方 **3.10** 浏览器 WASI 胶，没有 `docx_style_data`，也不跑本仓库的 Lua 插件）。

把 xpandoc 接到 Reader，需要单独做一版浏览器宿主（不是把 Wasmtime 塞进页面）：

1. 用本仓库测过的 **同一份** `pandoc.wasm` 字节替换 `vendor/pandoc-wasm/pandoc.wasm`（或并存并改 SHA 校验）。  
2. 把 `filters/` 整树作为 WASI 文件喂给 Worker（官方 `convert({ files })` 已经能挂额外文件）。  
3. 转换参数对齐 CLI 增强流水线，至少包括：  
   `-f docx+docx_style_data`、`--lua-filter=filters/docx-style.lua`、  
   `-M docx-preserve-font=true` 等、`--math-method=mathml`、`--extract-media`。  
4. 生产 HTML/EPUB **不要**把 `data-docx-*` 和样式图调试字段泄漏给读者；CLI 包装器默认会剥。浏览器链要自己做同等剥离。  
5. **浏览器 WASI ≠ Wasmtime 门禁。** 换 wasm 或滤镜后，仍然必须先过 `node scripts/test.mjs --engine=wasm --suite=all`。  
6. Reader 只能从固定本地 HTTP origin 跑（现网约定 `http://127.0.0.1:8742/`），`file://` 不够。  
7. 父应用是零构建静态站点：不要为了集成再引入打包器和 CDN。

未做完上述替换之前，网页上的“带样式 DOCX”请用下一节的**本机演示页**（它调用的就是 CLI 同一套引擎）。

---

## 5. 简单网页：上传 DOCX 做转换试验

演示页只绑 `127.0.0.1`，把文件交给 `pandoc-plus`，不上传任何远程。

```bash
cd /path/to/xpandoc
node web-demo/server.mjs
# 浏览器打开 http://127.0.0.1:8765/
```

环境变量：`PORT`（默认 8765）、`HOST`（默认 127.0.0.1）。不要改成 `0.0.0.0` 除非你明确要给局域网用。

页面可勾选保留字体/颜色/字号/高亮，选 profile 与 HTML 或 EPUB。HTML 在页内预览（样式来自 `styles.css`）；EPUB 下载。失败时显示包装器退出码和 stderr。

公式：pandoc 写出的是 **MathML**（`--math-method=mathml`，和 EPUB 相同）。EPUB 阅读器会排版 MathML；浏览器里直接把完整 HTML 塞进 `srcdoc` 往往看不出公式。演示页的 HTML 预览会用本机 KaTeX（父仓库 `vendor/markdown/katex`，若存在）按 MathML 里的 TeX annotation 排版。这只影响预览 iframe，不改转换产物。

这不是 mindmap 阅读器，也不替代 140 条目录。
