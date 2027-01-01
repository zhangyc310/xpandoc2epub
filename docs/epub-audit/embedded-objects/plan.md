# 实施与复测

主仓基线 740b210527f7af5862041d9715e511505a4023f8，docx-js b69d5db545bc24672f1803cc63711b2e8bc443f4，sites-docx a9dd36399126eaa60efd3679f9ca31188a66f908。主仓已有文档改动和未跟踪文件，三仓初始暂存区为空。内核清单 SHA-256 为 59b1e0ae1606132718c90d8fe9bac69edc1d6220e8a868230a99de911eab49f3，pandoc.wasm 为 73939703f5638d84e234cada97f4b28da91d337647370c32e11a53b2c22dd351。两阶段 books/summary.json 与 math/summary.json 逐本记录输入、输出、Go 单文件、WASM 和 JAR 哈希。[基线](before/books/summary.json) · [修复后](after/books/summary.json) · [基线公式](before/math/summary.json) · [最终公式](after/math/summary.json)

## 来源和方法

1. [Objects.docx](before/Objects.docx) 是 Python 3.10、Pillow 9.3.0 [构造](../oracle/object_sample.py)的 OPC 样本，沿用 fallbacks 的包头。二进制为无效标记字节。p1、p2 分别横和竖，p3 重用 p1，p4 与 p1 不同对象共图，p5、p6 为无图和外链，p7 的未知 Choice 用竖图、Fallback 用横图。只应显示一次横图。按段内两侧标识、关系目标、图片 SHA-256 与显示次数判断，不能只数资源。复跑复制保存的同一文件，重新生成会改变 ZIP 时间戳。
2. 使用独立网站仓 tests/fixtures/legacy-math 的五份样本。按该目录 README，2026-09-09 生成，public-samples 为 37 个 MIT 公开样本的程序包装，详见 public-provenance.json，其余为构造稿。复用 math_audit、mtef_report 对正文、表格和注释位置、结构树、可见预览与失败文字的判定。fallbacks 的前九个可读缓存含 WMF、EMF，后两处损坏或无图。旧公式分级部分依赖已知生成配方。
3. 本地 probe/C09-图表.docx 沿用 charts 样本，来源类别未独立确认。chart_audit 解析图表关系、工作簿、缓存和 SVG。没有刷新工作表或激活 OLE。三类输入先双端保存基线，再分别回归。单文件构建使用 CGO_ENABLED=0、wazero、内嵌 goja，运行不需要 Node 或浏览器。
4. 在内存副本中交换两条 img 引用、移除竖图资源、给图片伪造 structured 标识。各端各三例，6/6 命中，受影响位置均精确匹配，漏检 0，正常对照 14 个位置误报 0。未篡改原书。只代表该组故障。

## 从根目录执行

需要 Node 25.1、Go 1.25、JDK、锁定 JAR、Python 3.10+（Pillow、olefile 0.47）、Playwright 和 Chrome。需保留本地 probe、两座独立子仓及依赖。输出目录必须全新。

```bash
out="$(mktemp -d)/objects"
bash docs/epub-audit/oracle/objects.sh "$out"
python3 docs/epub-audit/oracle/object_diff.py docs/epub-audit/embedded-objects/before "$out" > "$out/comparison.csv"
```

[入口](../oracle/objects.sh)构建两端，运行 reader 和 Go 测试，调用 check.py 逐本校验，再运行[报告流程](../oracle/objects-report.sh)、[独立审计](../oracle/object_audit.py)和[布局检查](../oracle/object-view.cjs)。对比程序按 ZIP 成员和截图像素比较。布局测量与人工抽看分开记录，不能从 EPUBCheck 推断内容正确。
