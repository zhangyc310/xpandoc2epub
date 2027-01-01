from zipfile import ZipFile, ZIP_DEFLATED
from pathlib import Path
from lxml import etree as E
from copy import deepcopy

base = Path(__file__).parent
with ZipFile(base.parent / "linked-pictures/links.docx") as z, ZipFile(
    base / "layers.docx", "x", ZIP_DEFLATED
) as out:
    r = E.fromstring(z.read("word/document.xml"))
    w, wp, g, c = ["{" + r.nsmap[k] + "}" for k in ("w", "wp", "wpg", "wpc")]
    a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    b = r[0]
    tmpl = deepcopy(b[4])
    b.clear()

    def transform(t, x, y, width, height, angle, flip, child=False):
        t.clear()
        t.set("rot", str(angle * 60000))
        if flip:
            t.set(flip, "1")
        E.SubElement(t, a + "off", x=str(x * 10000), y=str(y * 10000))
        E.SubElement(t, a + "ext", cx=str(width * 10000), cy=str(height * 10000))
        if child:
            E.SubElement(t, a + "chOff", x="100000", y="200000")
            E.SubElement(t, a + "chExt", cx="3000000", cy="1800000")

    def pic(i, x, y, angle, flip):
        p = deepcopy(tmpl.find(".//{*}pic"))
        p.find(".//{*}cNvPr").attrib.update(dict(id=str(i), name="Tile " + str(i)))
        transform(p.find(".//{*}xfrm"), x, y, 70, 50, angle, flip)
        p.find(".//{*}srcRect").set("r", "12000")
        return p

    for j in range(2):
        p = deepcopy(tmpl)
        p.find(".//{*}t").text = ["Layers", "Canvas"][j]
        p.find(".//{*}extent").attrib.update(dict(cx="3600000", cy="2400000"))
        p.find(".//{*}docPr").attrib.update(
            dict(id=str(10 + j), name="Scene " + str(j), descr="Scene")
        )
        data = p.find(".//{*}graphicData")
        data.clear()
        data.set("uri", (c if j else g)[1:-1])
        root = E.SubElement(data, c + "wpc" if j else g + "wgp")
        if not j:
            E.SubElement(root, g + "cNvGrpSpPr")
            transform(
                E.SubElement(E.SubElement(root, g + "grpSpPr"), a + "xfrm"),
                0,
                0,
                360,
                240,
                10,
                "flipH",
                True,
            )
        root.append(pic(20 + j, 35, 76, 25, "flipV"))
        group = E.SubElement(root, g + "wgp" if j else g + "grpSp")
        if not j:
            E.SubElement(group, g + "cNvPr", id="45", name="Inner")
        E.SubElement(group, g + "cNvGrpSpPr")
        transform(
            E.SubElement(E.SubElement(group, g + "grpSpPr"), a + "xfrm"),
            155,
            58,
            142,
            110,
            330,
            "flipV",
            True,
        )
        group.append(pic(30 + j, 32, 60, 15, "flipH"))
        group.append(pic(40 + j, 182, 105, 315, None))
        b.append(p)
        E.SubElement(E.SubElement(E.SubElement(b, w + "p"), w + "r"), w + "t").text = (
            "组合图下方正文，不应覆盖图片。" * 4
        )
    for n in z.namelist():
        out.writestr(n, E.tostring(r) if n == "word/document.xml" else z.read(n))
