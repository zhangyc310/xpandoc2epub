"""Synthetic linked and unlinked picture pairs from the existing Word fixture."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from copy import deepcopy
from lxml import etree as E

d = Path(__file__).parent
with ZipFile(d.parent / "accessibility/fixtures/word.docx") as z, ZipFile(
    d / "links.docx", "x", ZIP_DEFLATED
) as o:
    root = E.fromstring(z.read("word/document.xml"))
    w = "{" + root.nsmap["w"] + "}"
    body = root.find(w + "body")
    template = deepcopy(body[12])
    body.clear()
    for idx, mode in enumerate(["crop", "rotate", "both", "plain"]):
        for linked in [False, True]:
            p = deepcopy(template)
            body.append(p)
            label = mode + (" link" if linked else " control")
            p.find(".//{*}t").text = label + " "
            link = p.find(w + "hyperlink")
            if not linked:
                p.append(link[0])
                p.remove(link)
            prop = p.find(".//{*}docPr")
            prop.set("id", str(1 + idx * 2 + linked))
            prop.set("descr", label)
            for k in ["extent", "ext"]:
                for e in p.iter("{*}" + k):
                    if "cx" in e.attrib:
                        e.attrib.update(dict(cx="1440000", cy="1080000"))
            if mode in ("crop", "both"):
                fill = p.find(".//{*}blipFill")
                fill.insert(
                    1,
                    E.Element(
                        "{" + E.QName(fill[0]).namespace + "}srcRect",
                        l="25000",
                        t="10000",
                        r="0",
                        b="15000",
                    ),
                )
            if mode in ("rotate", "both"):
                p.find(".//{*}xfrm").attrib.update(dict(rot="1800000", flipH="1"))
    for n in z.namelist():
        o.writestr(n, E.tostring(root) if n == "word/document.xml" else z.read(n))
