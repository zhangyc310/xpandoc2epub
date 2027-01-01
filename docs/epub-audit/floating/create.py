from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from copy import deepcopy
from lxml import etree as E
import sys

d = Path(__file__).parent
with ZipFile(d.parent / "linked-pictures/links.docx") as z, ZipFile(
    sys.argv[1], "x", ZIP_DEFLATED
) as out:
    r = E.fromstring(z.read("word/document.xml"))
    w, wp, wps, rel = ["{" + r.nsmap[k] + "}" for k in ("w", "wp", "wps", "r")]
    a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    body = r[0]
    base = deepcopy(body[5])
    body.clear()

    def para(text):
        p = E.Element(w + "p")
        E.SubElement(E.SubElement(p, w + "r"), w + "t").text = text
        return p

    for i, label in enumerate(["River", "Mountain", "Forest", "Garden"], 1):
        p = deepcopy(base)
        p.find(".//{*}t").text = label + " "
        link = p.find(w + "hyperlink")
        p.append(link[0])
        p.remove(link)
        im = p.find(".//{*}inline")
        prop = im.find(wp + "docPr")
        prop.attrib.update(dict(id=str(i), name="Photo " + str(i), descr=label))
        if i != 3:
            E.SubElement(prop, a + "hlinkClick").set(rel + "id", "rId6")
        x = im.find(".//{*}xfrm")
        x.attrib.update(
            dict(rot=str(60000 * [35, 325, 90, 15][i - 1]), flipH=str(i % 2), flipV="1")
        )
        im.find(".//{*}srcRect").set("r", "12000")
        if i < 3:
            im.tag = wp + "anchor"
            im.attrib.update(
                dict(
                    simplePos="0",
                    relativeHeight=str(i),
                    behindDoc="0",
                    locked="0",
                    layoutInCell="1",
                    allowOverlap="0",
                    distL="114300",
                    distR="114300",
                )
            )
            im.insert(0, E.Element(wp + "simplePos", x="0", y="0"))
            for j, (key, ref, kind, value) in enumerate(
                [
                    ("H", "column", "align", "left" if i == 1 else "right"),
                    ("V", "paragraph", "posOffset", "0"),
                ],
                1,
            ):
                pos = E.Element(wp + "position" + key, relativeFrom=ref)
                E.SubElement(pos, wp + kind).text = value
                im.insert(j, pos)
            im.insert(5, E.Element(wp + "wrapSquare", wrapText="bothSides"))
        if i == 4:
            outer = deepcopy(p)
            outer.find(".//{*}t").text = "Box "
            op = outer.find(".//{*}docPr")
            op.clear()
            op.attrib.update(dict(id="5", name="Box"))
            ext = outer.find(".//{*}extent")
            ext.attrib.update(dict(cx="2520000", cy="2160000"))
            data = outer.find(".//{*}graphicData")
            data.clear()
            data.set("uri", wps[1:-1])
            shape = E.SubElement(data, wps + "wsp")
            E.SubElement(shape, wps + "cNvSpPr", txBox="1")
            sp = E.SubElement(shape, wps + "spPr")
            tr = E.SubElement(sp, a + "xfrm")
            E.SubElement(tr, a + "off", x="0", y="0")
            E.SubElement(tr, a + "ext", **dict(ext.attrib))
            E.SubElement(E.SubElement(sp, a + "prstGeom", prst="rect"), a + "avLst")
            E.SubElement(sp, a + "noFill")
            E.SubElement(E.SubElement(shape, wps + "txbx"), w + "txbxContent").append(p)
            E.SubElement(shape, wps + "bodyPr")
            p = outer
        body.append(p)
        body.append(para(("正文环绕检查，图片边缘不应遮挡本段文字。" * 12)))
    for n in z.namelist():
        out.writestr(n, E.tostring(r) if n == "word/document.xml" else z.read(n))
