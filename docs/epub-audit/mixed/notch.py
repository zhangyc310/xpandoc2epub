from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from lxml import etree as E
from copy import deepcopy
import sys

base = Path(__file__).parent
with ZipFile(base / "contour.docx") as z, ZipFile(
    base / "notch.docx", "x", ZIP_DEFLATED
) as o:
    r = E.fromstring(z.read("word/document.xml"))
    rels = E.fromstring(z.read("word/_rels/document.xml.rels"))
    w, wp, rel = ["{" + r.nsmap[k] + "}" for k in ["w", "wp", "r"]]
    runs = [
        deepcopy(next(a.iterancestors(w + "r")))
        for a in list(r.iter(wp + "anchor"))[:2]
    ]
    b = r[0]
    b.clear()
    for j, run in enumerate(runs):
        p = E.SubElement(b, w + "p")
        p.append(run)
        a = run.find(".//{*}anchor")
        a.set("distL", "0")
        a.set("distR", "0")
        for tag in ["srcRect", "hlinkClick"]:
            old = a.find(".//{*}" + tag)
            old.getparent().remove(old)
        a.find(".//{*}xfrm").attrib.clear()
        for ext in a.iter():
            if "cx" in ext.attrib:
                ext.attrib.update(dict(cx="1714500", cy="2857500"))
        a.find(".//{*}blip").set(rel + "embed", "rNotch" + str(j))
        poly = a.find(".//{*}wrapPolygon")
        pts = [
            (0, 0),
            (0, 21600),
            (21600, 21600),
            (21600, 17280),
            (7200, 17280),
            (7200, 4320),
            (21600, 4320),
            (21600, 0),
            (0, 0),
        ]
        for el, (x, y) in zip(poly, pts):
            el.attrib.update(dict(x=str(21600 - x if j else x), y=str(y)))
        E.SubElement(E.SubElement(p, w + "r"), w + "t").text = (
            "凹口环绕，正文进入透明区域，避开实色边缘。" * 30
        )
        name = "media/notch" + str(j) + ".png"
        o.writestr("word/" + name, (Path(sys.argv[1]) / (str(j) + ".png")).read_bytes())
        E.SubElement(
            rels,
            rels[0].tag,
            Id="rNotch" + str(j),
            Type=r.nsmap["r"] + "/image",
            Target=name,
        )
    for name in z.namelist():
        if name == "word/document.xml":
            data = E.tostring(r)
        elif name == "word/_rels/document.xml.rels":
            data = E.tostring(rels)
        else:
            data = z.read(name)
        o.writestr(name, data)
