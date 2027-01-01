"""Create a NEW input for manual Word Save As. Run at project root."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from copy import deepcopy
from lxml import etree as E
import sys

z = ZipFile(next(Path("probe").glob("C08-*.docx")))
root = E.fromstring(z.read("word/document.xml"))
w = "{" + root.nsmap["w"] + "}"
body = root.find(w + "body")
inline = root.xpath('//*[local-name()="inline"][.//*[local-name()="pic"]]')[0]
body.clear()
rels = E.fromstring(z.read("word/_rels/document.xml.rels"))
rel = next(x for x in rels if x.get("Id") == "rId4")
link = deepcopy(rel)
link.attrib.update(
    dict(
        Id="rId901",
        Type=rel.get("Type").replace("/image", "/hyperlink"),
        TargetMode="External",
        Target="https://example.org/",
    )
)
rels.append(link)
for i, (descr, title) in enumerate(
    [
        ("左侧蓝色区域", None),
        (None, "路线总览"),
        ("入口位于北侧", "入口图"),
        ("出口", "出口"),
        (None, None),
        ("", None),
        (None, None),
        ("冲突装饰", None),
        ('双语 "A&B" <通道> 日本語\n' + "长描述 café " * 12, None),
        ("图例甲", None),
        ("图例乙", None),
        ("图例甲", None),
        ("访问说明", None),
        ("图 1 北门", None),
        ("北侧入口处有台阶", None),
        ("旋转标记", None),
        ("单元格图", None),
        ("隐藏测试词", None),
        ("删除测试词", None),
        (None, None),
    ],
    1,
):
    parent = body
    if i == 17:
        tbl = E.SubElement(body, w + "tbl")
        E.SubElement(E.SubElement(tbl, w + "tblGrid"), w + "gridCol", {w + "w": "3200"})
        parent = E.SubElement(E.SubElement(tbl, w + "tr"), w + "tc")
    p = E.SubElement(parent, w + "p")
    E.SubElement(E.SubElement(p, w + "r"), w + "t").text = "AX%02d " % i + (
        "北侧入口处有台阶" if i == 15 else ""
    )
    if i == 13:
        p = E.SubElement(p, w + "hyperlink", {"{" + root.nsmap["r"] + "}id": "rId901"})
    if i == 19:
        p = E.SubElement(p, w + "del", {w + "id": "19", w + "author": "QA"})
    r = E.SubElement(p, w + "r")
    if i == 18:
        E.SubElement(E.SubElement(r, w + "rPr"), w + "vanish")
    x = deepcopy(inline)
    E.SubElement(r, w + "drawing").append(x)
    x.attrib.clear()
    d = x.find("{*}docPr")
    d.attrib.update(dict(id=str(i), name="Picture " + str(i)))
    if descr != None:
        d.set("descr", descr)
    if title:
        d.set("title", title)
    if i == 20:
        x.find(".//{*}cNvPr").set("descr", "子级描述")
    if i == 12:
        x.find(".//{*}blip").set(
            "{" + root.nsmap["r"] + "}embed",
            next(y.get("Id") for y in rels if y.get("Target") == "media/image2.png"),
        )
    if i == 16:
        x.find(".//{*}xfrm").attrib.update(dict(rot="1800000", flipH="1"))
    if i in (7, 8):
        d.append(
            E.fromstring(
                b'<a:extLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>'
            )
        )
    if i == 14:
        E.SubElement(
            E.SubElement(E.SubElement(body, w + "p"), w + "r"), w + "t"
        ).text = "图 1 北门"
with ZipFile(sys.argv[1], "x", ZIP_DEFLATED) as out:
    for name in z.namelist():
        obj = {"word/document.xml": root, "word/_rels/document.xml.rels": rels}.get(
            name
        )
        out.writestr(name, E.tostring(obj) if obj is not None else z.read(name))
