"""Programmatic edge cases based on the isolated QA package."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from lxml import etree as E
from copy import deepcopy

home = Path(__file__).parent / "fixtures"
z = ZipFile(home / "word.docx")
root = E.fromstring(z.read("word/document.xml"))
w = "{" + root.nsmap["w"] + "}"
r = "{" + root.nsmap["r"] + "}"
body = root.find(w + "body")
pic = deepcopy(body[0])
body.clear()
rels = E.fromstring(z.read("word/_rels/document.xml.rels"))
img = next(e for e in rels if e.get("Target") == "media/image1.png")
ct = E.fromstring(z.read("[Content_Types].xml"))
ctns = E.QName(ct).namespace
E.SubElement(ct, "{" + ctns + "}Default", Extension="svg", ContentType="image/svg+xml")
files = {}


def picture(i, label=None):
    p = deepcopy(pic)
    p.find(".//{*}t").text = "图例%02d " % i
    prop = p.find(".//{*}docPr")
    prop.attrib.clear()
    prop.attrib.update(dict(id=str(i), name="Shape " + str(i)))
    if label:
        prop.set("descr", label)
    return p


for i in range(1, 5):
    p = picture(i, "作者标注的蓝色矩形" if i == 1 else None)
    body.append(p)
    ext = E.fromstring(
        b'<a:extLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main"/></a:ext></a:extLst>'
    )
    rid = "rSvg" + str(i)
    ext[0][0].set(r + "embed", rid)
    p.find(".//{*}blip").append(ext)
    rel = deepcopy(img)
    rel.set("Id", rid)
    rel.set("Target", "media/shape%d.svg" % i)
    rels.append(rel)
    aria = (
        'role="img" aria-labelledby="t" aria-describedby="d"'
        if i < 3
        else ('role="img" aria-label="蓝色方块"' if i == 3 else "")
    )
    labels = '<title id="t">色卡</title><desc id="d">蓝色矩形</desc>' if i < 3 else ""
    files[
        "word/" + rel.get("Target")
    ] = f'<svg xmlns="http://www.w3.org/2000/svg" {aria} viewBox="0 0 80 60">{labels}<rect width="80" height="60" fill="#168"/></svg>'.encode()
for i, kind in enumerate(["footnote", "endnote"], 5):
    part = kind + "s.xml"
    rel = deepcopy(img)
    rel.set("Id", "r" + kind)
    rel.set("Target", part)
    rel.set("Type", rel.get("Type").replace("/image", "/" + kind + "s"))
    rels.append(rel)
    E.SubElement(
        ct,
        "{" + ctns + "}Override",
        PartName="/word/" + part,
        ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml."
        + kind
        + "s+xml",
    )
    notes = E.Element(w + kind + "s", nsmap=root.nsmap)
    note = E.SubElement(notes, w + kind, {w + "id": "1"})
    note.append(picture(i, "脚注色块" if i == 5 else "尾注色块"))
    E.SubElement(
        E.SubElement(E.SubElement(body, w + "p"), w + "r"),
        w + kind + "Reference",
        {w + "id": "1"},
    )
    nr = E.Element(rels.tag, nsmap=rels.nsmap)
    nr.append(deepcopy(img))
    files["word/_rels/" + part + ".rels"] = E.tostring(nr)
    files["word/" + part] = E.tostring(notes)
files.update(
    {
        "[Content_Types].xml": E.tostring(ct),
        "word/document.xml": E.tostring(root),
        "word/_rels/document.xml.rels": E.tostring(rels),
    }
)
with ZipFile(home / "svg.docx", "x", ZIP_DEFLATED) as out:
    for f in z.namelist():
        if f not in files:
            out.writestr(f, z.read(f))
    for f, b in files.items():
        out.writestr(f, b)
