# 12 出版信息与资源完整性

[开发方案及样本来源](plan.md) · [逐项结果](publication.csv) · [修复前依赖图](before/graphs.json) · [修复后依赖图](after/graphs.json) · [代码差异](changes.diff) · [截图差异范围](pixels.json) · [故障注入](after/mutations.json)

## 结论

每轮两份纯程序 DOCX，三种导出情形，每个情形分别生成原生 docx-js 和 Go + wazero EPUB。每行同时核对两端，任一端不符合即失败。行数包含同一问题在不同场景的重复表现。

|阶段|通过|失败|源稿缺失|未知|不适用|
|---|---:|---:|---:|---:|---:|
|修复前|14|14|6|3|2|
|修复后|28|0|6|3|2|

空属性稿六项没有来源，回退值随引擎而异。创建时间不能证明出版日期，三种情形均记未知。JS 未输出 dc:date，Go 输出转换时刻，不能用作原书出版日期。两种未传封面的情形不适用。允许差异包括无来源时的语言回退、资源路径、封面尺寸与生成标识符，不单独加分。未执行项见下文。

基线六本与复测六本 EPUBCheck 5.3.0 均为 0 messages。每本 JSON 与 EPUB 同名。summary.json 只含 check.py 处理的四本，另外两本 override 由专项脚本单独运行和检查。Go 的 FONT_FILE_UNVERIFIED 是转换器发出的字体文件未验证提示，本次没有验证字体嵌入。

两端各在封面书的内存副本中分别替换封面、移除图片登记、在两级导入 CSS 中添加失效字体 URL、改错 MIME、加入未引用的敏感文件。独立检查器检出 10/10，漏检 0。两组正常嵌套 CSS 对照和修复后六本的资源检查均无误报。开发中修正了对 @import url() 和 Apple 显示选项文件的误报。注入结果仅代表专项检查器。

## 截图与复测

Chrome 159.0.8154.113 直接读取解包后的 XHTML，保留各自样式，视口高 844，宽 320、390、768，根字号 100%、125%、150%、200%。每轮 72 个正文视图与 24 个封面视图。逐行 Range 矩形与图片矩形检查左右边界及重叠，实点 Retour 并验证目标 ID，检查红蓝与封面紫色像素。两轮各 72 次跳转成功，均未检出矩形越界或重叠。基线 Go 36 个正文视图缺图，修复后恢复。重拍等待字体和两帧后，仅这 36 对截图有像素变化。JS 36 对正文和两端 24 对封面逐像素相同。

[Go 修复前](before/海岸-go-body-320-200.png) · [Go 修复后](after/海岸-go-body-320-200.png) · [JS 对照](after/海岸-js-body-320-200.png) · [Go 封面](after/override-go-cover-390-125.png) · [JS 封面](after/override-js-cover-390-125.png) · [基线测量](before/layout.json) · [复测测量](after/layout.json)

从 xpandoc 根目录运行。入口复制已存基线，使用同字节 DOCX 重建当前端，输出到新目录。保留基线不会回切工作树。需要 Go、Node、Python 3 与 Pillow、Java、Chrome 和可解析的 Playwright。

```bash
export PATH="$HOME/.nvm/versions/node/v25.1.0/bin:$PATH:/opt/homebrew/bin"
bash docs/epub-audit/oracle/publication.sh
```

未执行真实稿、Word 另存、其他平台、专用 EPUB 阅读器、网站与线上验收。多作者覆盖单个 creator 中的分号署名，未验证多条独立 creator 或角色拆分。隐私测试仅验证 lastModifiedBy 标记及孤立文件，不推断署名字符串是否属于内部账户。无障碍、纸张分页和页眉页脚独有声明按本阶段跳过。
