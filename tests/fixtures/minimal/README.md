# minimal/hello.docx

合成 OOXML：一个 run，Times New Roman，`w:sz=24`，`w:color=FF0000`，文本 `Hello`。

用于 M0 运行时探针和未增强转换。官方 Reader **不会**把这些 rPr 变成 AST 属性；那是 DEV-03 的采集范围。
