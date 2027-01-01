from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from lxml import etree as E
from copy import deepcopy

base = Path(__file__).parent


def put(z, o, r, rels=None):
    for name in z.namelist():
        data = z.read(name)
        if name == "word/document.xml":
            data = E.tostring(r)
        if name == "word/_rels/document.xml.rels" and rels is not None:
            data = E.tostring(rels)
        o.writestr(name, data)


with ZipFile(base.parent / "composite/layers.docx") as z, ZipFile(
    base / "mix.docx", "x", ZIP_DEFLATED
) as o:
    r = E.fromstring(z.read("word/document.xml"))
    rels = E.fromstring(z.read("word/_rels/document.xml.rels"))
    a = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    s = "{" + r.nsmap["wps"] + "}"
    with ZipFile(next((base.parents[2] / "probe").glob("C08*.docx"))) as probe:
        for i in [2, 3]:
            n = f"media/tile{i}.png"
            o.writestr("word/" + n, probe.read(f"word/media/image{i}.png"))
            E.SubElement(
                rels,
                rels[0].tag,
                Id=f"rTile{i}",
                Type=r.nsmap["r"] + "/image",
                Target=n,
            )

    def shape(i, line, x, y, w, h, colour):
        el = E.Element(s + "wsp")
        E.SubElement(el, s + "cNvPr", id=str(i), name="Vector " + str(i))
        E.SubElement(el, s + ("cNvCnPr" if line else "cNvSpPr"))
        sp = E.SubElement(el, s + "spPr")
        t = E.SubElement(sp, a + "xfrm", rot="900000", flipH="1")
        E.SubElement(t, a + "off", x=str(x * 10000), y=str(y * 10000))
        E.SubElement(t, a + "ext", cx=str(w * 10000), cy=str(h * 10000))
        E.SubElement(
            E.SubElement(
                sp, a + "prstGeom", prst="straightConnector1" if line else "rect"
            ),
            a + "avLst",
        )
        if not line:
            E.SubElement(E.SubElement(sp, a + "solidFill"), a + "srgbClr", val=colour)
        ln = E.SubElement(sp, a + "ln", w="32000")
        E.SubElement(E.SubElement(ln, a + "solidFill"), a + "srgbClr", val="233750")
        if line:
            E.SubElement(ln, a + "tailEnd", type="triangle")
        E.SubElement(el, s + "bodyPr")
        return el

    for j, choice in enumerate(r.iter("{*}Choice")):
        pics = list(choice.iter("{*}pic"))
        for pic, rel in zip(
            pics, (["rId4", "rTile2", "rTile3"], ["rTile3", "rId4", "rTile2"])[j]
        ):
            pic.find(".//{*}blip").set("{" + r.nsmap["r"] + "}embed", rel)
        pics[0].addnext(shape(80 + j, False, 58, 88, 24, 26, "FF9B33"))
        pics[1].addprevious(shape(90 + j, False, 25, 49, 84, 72, "19C4A5"))
        pics[1].addnext(shape(100 + j, True, 110, 72, 65, 57, "000000"))
    put(z, o, r, rels)
with ZipFile(base.parent / "composite/flow.docx") as z, ZipFile(
    base / "contour.docx", "x", ZIP_DEFLATED
) as o:
    r = E.fromstring(z.read("word/document.xml"))
    for i, poly in enumerate(r.iter("{*}wrapPolygon")):
        pts = [
            (0, 0),
            (0, 21600),
            (21600, 21600),
            (21600, 13500),
            (13500, 13500),
            (13500, 8100),
            (21600, 8100),
            (21600, 0),
            (0, 0),
        ]
        for k, (x, y) in enumerate(pts):
            if k >= len(poly):
                poly.append(deepcopy(poly[-1]))
            poly[k].attrib.update(dict(x=str(21600 - x if i else x), y=str(y)))
    put(z, o, r)
