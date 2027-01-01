# 退出码

与任务书 §12.3 一致。包装器、Runner 和测试脚本共用同一张表。

| 退出码 | 常量 | 含义 |
| --- | --- | --- |
| 0 | `OK` | 成功。允许存在已记录且策略允许的 warning。`--help` / `--version` 走这里。 |
| 2 | `USAGE` | 参数或配置错误。未知 CLI 参数必须是 2，不能忽略。 |
| 3 | `ENGINE` | 引擎、协议、hash 或运行时不兼容。包括：无 `pandoc.wasm`、无 Wasmtime、manifest SHA-256 缺失/不匹配、无法握手 `docx_style_data` 却请求了 preserve\*。**不得静默改用 PATH 上的 pandoc。** |
| 4 | `INPUT` | 输入格式/损坏/安全预检失败；语料目录不存在。 |
| 5 | `CONVERT` | Reader / Filter / Writer 转换失败。 |
| 6 | `OUTPUT` | 输出/资源/EPUB 验证失败。 |
| 7 | `BUDGET` | 时间、内存、解压等预算超限。 |
| 8 | `BATCH` | 批量任务存在失败项，或测试/语料套件什么都没跑（`not-run`）。 |

取消（Ctrl-C）保持宿主信号退出约定，不另设项目退出码。

## M0 实际行为

| 命令 | 预期 |
| --- | --- |
| `pandoc-plus --help` | 0 |
| `pandoc-plus --not-a-flag` | 2 |
| `pandoc-plus hello.docx -o out.html`（无 preserve） | 0（官方未打补丁 WASM） |
| `pandoc-plus --preserve-font hello.docx -o x.html` | 3（不能握手 `docx_style_data`） |
| `pandoc-wasm-run -- --version` | 0 |
| `scripts/runtime-probe.mjs --engine=wasm` | 0（官方 wasm 已就位时） |
| `scripts/test.mjs --engine=wasm --suite=all` | 8（140 条 not-run） |
| `scripts/test-corpus.mjs`（无 `--input-dir`） | 非 0，报告 `not-run` |
| `scripts/build.mjs` | 3（GHC-WASI 未锁定，拒绝从源码构建） |
