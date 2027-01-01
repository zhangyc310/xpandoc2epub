# 旧公式与预览依赖许可证

| 组件 | 许可证/材料 | 来源 |
| --- | --- | --- |
| 新 Haskell CFB/WMF/MTEF 模块及 Pandoc 补丁 | GPL-2.0-or-later，沿用 Pandoc；`../pandoc-3.13/` | 当前 `upstream/src/Text/Pandoc/Readers/Docx/Math/` 与 `patches/0006` |
| texmath 0.13.3.3 与本地窄补丁 | GPL-2.0-or-later，`texmath/LICENSE`；原版与修补归档均保留许可证 | 冻结依赖图、`build-support/legacy-math/texmath-0.13.3.3-legacy-math.patch` |
| Symbol 映射数据 | 沿用 Pandoc Symbols 模块许可证 | `upstream/src/Text/Pandoc/Readers/Docx/Symbols.hs` |
| rtf.js 3.0.9 / WMFJS | MIT，`npm/rtf.js/LICENSE` | [rtf.js](https://github.com/tbluemel/rtf.js) |
| jsdom 26.1.0 | MIT，`npm/jsdom/LICENSE.txt` | [jsdom](https://github.com/jsdom/jsdom) |
| emf-to-png 0.2.1 包装代码 | MIT，`npm/emf-to-png/LICENSE` | [emf2png](https://github.com/Dantusaikamal/emf2png) |
| 随 emf-to-png 的 libemf2svg WASM | libemf2svg 为 GPL，不能仅按 npm 包的 MIT 标签判断；`libemf2svg/LICENSE` | [libemf2svg](https://github.com/kakwa/libemf2svg) |
| libemf2svg 的 libuemf / fmem 材料 | GPL / MIT，见 `libemf2svg/vendor/` | 同上 |
| 公开 MTEF/CFB 样本及预期 XML | MIT，样本目录有原 LICENSE | [jure/mathtype](https://github.com/jure/mathtype/tree/80413caa2b57d957a3c4ec20c2a681606a937c92/spec/fixtures) |

npm 的直接与传递依赖版本、来源 integrity、许可证文件及 SHA-256 汇总在 `npm-dependencies.json`。关键运行文件与直接依赖 tarball SHA-256 在 `build-support/legacy-math/preview-dependencies.json`。只复制本机实际安装的平台依赖；其他平台可选包仍由根目录 `package-lock.json` 锁定。

libemf2svg 许可证材料取自 `658a718de180666d342a78fd4046ec1f41e65e17`。`emf-to-png` 发布包的 gitHead 为 `dcdf48909807531b438f3ac2967e21c45dea5411`，其构建脚本未记录 libemf2svg 的固定 commit，故上述许可证快照不代表能证明 WASM 的精确 libemf2svg 源码版本。本次锁定 npm 发行字节；没有对外发布，后续分发时须另外处理对应源码交付，不能把整个渲染器按 MIT 重新标记。

本项目自写包装器、测试与构造样本沿用项目原有许可边界；本次未为整个实现仓库另选许可证。
