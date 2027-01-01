# Pandoc 3.13 升级记录

本次将内核从 Pandoc 3.11 升级到 3.13，并迁移 `patches/series` 中的七个 DOCX 补丁，保留样式采集、旧 MTEF 公式 MathML 与 LaTeX 注释支持。

## 锁定输入与产物

- Pandoc 3.13 上游提交：`30b135468435dc4fbccfc2694508fa8e3e9ddc33`。
- texmath：0.13.3.3，原始源码、扩展补丁与修改后源码归档位于 `build-support/legacy-math/`，哈希由 `build-lock.json` 锁定。
- 验收 WASM SHA-256：`9c3b140e09cc240ff7cf26cff93181f53121606d2c60c1b299adaf58ae217f52`。
- 官方未打补丁 WASM SHA-256：`6f4d43505a545fbfbe3ace4cd1204a7a5d5aea4a7a93c22f09056c0a9381bb4a`，仅用于对照与缺失扩展拒绝测试。
- 完整源码、工具链、补丁与构建输入记录见 `dist/source-build-manifest.json`；二进制身份见 `dist/manifest.json`。

## 源码与构建

默认工作树改为 `upstream-3.13/`，由 `build-lock.json` 的 `pandoc.sourceDirectory` 指定；旧 `upstream/` 保留。新机器先获取锁定的上游提交，再运行 `scripts/apply-patches.sh /path/to/clean-pandoc-3.13` 重放补丁。构建脚本支持 `--upstream-dir=PATH` 与 `--build-dir=PATH`，依赖仍使用冻结配置与本地源码归档。具体操作见 `docs/howto.md`。

网站是 `sites-docx/` 独立仓库，使用 `scripts/sync-engine.py` 同步引擎分片、版本信息、适配器及对应源码，并校验完整哈希。网站提交与内核提交分别管理。

## 本轮已有验证

- 实际 WASM 核心目录测试：140/140 通过；通用视觉渲染项目仍为 `not-evaluated`。
- Pandoc 3.13 上游回归：14 项通过，覆盖域代码、链接提示、表格与修订等；样本来源和哈希见 `tests/fixtures/upstream-3.13/manifest.json`。
- 网站测试、类型检查、静态构建及代表性本地产物 EPUBCheck 已通过；测试记录位于网站未入 Git 的 `test-output/pandoc-3.13-upgrade/`。
- 正式域名、原 Sites v9 与 docx2epub.lib.gs 已同步该引擎。发布验证与本地测试分别记录；本轮发布未重新进行浏览器公式转换或下载文件验收，不将本地产物 EPUBCheck 当作浏览器下载验收。
