from zipfile import ZipFile, ZIP_DEFLATED
from pathlib import Path
from lxml import etree as E
from copy import deepcopy

base = Path(__file__).parent
with ZipFile(base.parent / "floating/wrap/wrap.docx") as z, ZipFile(
    base / "flow.docx", "x", ZIP_DEFLATED
) as out:
    r = E.fromstring(z.read("word/document.xml"))
    w, wp = ["{" + r.nsmap[k] + "}" for k in ("w", "wp")]
    b = r[0]
    anchors = list(r.iter(wp + "anchor"))
    runs = [deepcopy(next(i.iterancestors(w + "r"))) for i in anchors]
    b.clear()
    for j in range(2):
        p = E.SubElement(b, w + "p")
        for k, mode in enumerate(["Tight", "Through"] if not j else ["TopAndBottom"]):
            run = deepcopy(runs[k])
            p.append(run)
            anchor = run.find(".//" + wp + "anchor")
            prop = anchor.find(wp + "docPr")
            prop.set("id", str(j * 2 + k + 1))
            prop.set("descr", mode)
            prop.set("name", mode)
            old = anchor.find(wp + "wrapSquare")
            wrap = E.Element(wp + "wrap" + mode)
            anchor.replace(old, wrap)
            if not j:
                wrap.set("wrapText", "bothSides")
                poly = E.SubElement(wrap, wp + "wrapPolygon", edited="1")
                for i, (x, y) in enumerate(
                    [(0, 0), (0, 21600), (21600, 21600), (21600, 0), (0, 0)]
                ):
                    E.SubElement(
                        poly, wp + ("lineTo" if i else "start"), x=str(x), y=str(y)
                    )
            else:
                anchor.find(".//" + wp + "align").text = "center"
        E.SubElement(E.SubElement(p, w + "r"), w + "t").text = (
            "同段浮动正文测试，文字与两幅图片不能重叠。" if not j else "上下环绕正文应位于图片下方。"
        ) * 16
    for name in z.namelist():
        out.writestr(
            name, E.tostring(r) if name == "word/document.xml" else z.read(name)
        )
