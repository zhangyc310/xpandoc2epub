"""Frozen Word fixtures only. Measure in the Word outer frame, never converter coordinates."""
import sys, json, hashlib, math
from pathlib import Path
from zipfile import ZipFile
from urllib.parse import urljoin
import numpy as np
from lxml import etree as E

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "oracle"))
from integrity import publication

out = Path(sys.argv[1]).resolve()
sha = lambda data: hashlib.sha256(data).hexdigest()


def translate(x, y):
    return np.array([[1, 0, x], [0, 1, y], [0, 0, 1]])


def pair(x, tag, keys):
    el = x.find("{*}" + tag)
    return [int(el.get(k)) for k in keys]


def collect(el, parent, extent, path, scale=np.ones(2)):
    kind = E.QName(el).localname
    if kind != "wpc":
        t = el.find("./*/{*}xfrm")
        x, y = pair(t, "off", "xy")
        width, height = pair(t, "ext", ["cx", "cy"])
        x, y = np.array([x,y])*scale
        width, height = np.array([width,height])*scale
        rad = math.radians(int(t.get("rot", "0")) / 60000)
        co, si = math.cos(rad), math.sin(rad)
        m = (
            parent
            @ translate(x + width / 2, y + height / 2)
            @ np.array([[co, -si, 0], [si, co, 0], [0, 0, 1]])
            @ np.diag([-1 if t.get(k) == "1" else 1 for k in ["flipH", "flipV"]] + [1])
        )
        if kind in ("pic", "wsp"):
            quad = m @ np.array(
                [
                    [-width / 2, width / 2, width / 2, -width / 2],
                    [-height / 2, -height / 2, height / 2, height / 2],
                    [1] * 4,
                ]
            )
            if kind == "wsp":
                geom = el.find(".//{*}prstGeom").get("prst")
                corners = quad[:2].T / extent
                if geom in ("straightConnector1", "line"):
                    vectors.append(
                        dict(kind="line", path=path, corners=corners[[0, 2]].tolist())
                    )
                else:
                    fill = "#" + el.find(".//{*}solidFill/{*}srgbClr").get("val")
                    siblings = list(el.getparent())
                    photo = next(c for c in siblings if E.QName(c).localname == "pic")
                    rid = photo.find(".//{*}blip").get("{" + r.nsmap["r"] + "}embed")
                    front = (
                        "rect" if siblings.index(el) > siblings.index(photo) else "img"
                    )
                    vectors.append(
                        dict(
                            kind="rect",
                            path=path,
                            fill=fill,
                            front=front,
                            hasPhoto=rid in rels,
                            corners=corners.tolist(),
                        )
                    )
                return
            ref = el.find(".//{*}blip").get("{" + r.nsmap["r"] + "}embed")
            if ref not in rels and sample == "gap":
                return
            crop = el.find(".//{*}srcRect")
            pics.append(
                dict(
                    path=path,
                    corners=(quad[:2].T / extent).tolist(),
                    crop=[int(crop.get(k, "0")) / 100000 for k in "ltrb"],
                    media=sha(z.read(urljoin("word/document.xml", rels[ref]))),
                )
            )
            return
        ox, oy = pair(t, "chOff", "xy")
        cw, ch = pair(t, "chExt", ["cx", "cy"])
        scale = np.array([width / cw, height / ch])
        parent = m @ translate(*(-scale * [ox + cw/2, oy + ch/2]))
    for i, c in enumerate(el):
        if E.QName(c).localname in ("pic", "grpSp", "wgp", "wsp"):
            collect(c, parent, extent, path + [i], scale)


mixed = "--mixed" in sys.argv
if mixed:
    here = here.parent / "mixed"
samples = ["mix", "gap", "contour"] if mixed else ["layers", "flow"]
if "--tiles" in sys.argv:
    here = here.parent / "geometry"
    samples = ["tiles"]
for sample in samples:
    vectors = []
    composite = sample not in ("flow", "contour")
    doc = here / (sample + ".docx")
    pics = []
    with ZipFile(doc) as z:
        r = E.fromstring(z.read("word/document.xml"))
        rels = {
            e.get("Id"): e.get("Target")
            for e in E.fromstring(z.read("word/_rels/document.xml.rels"))
        }
        for d in r.iter("{*}drawing"):
            if next(d.iterancestors("{*}Fallback"), None) is not None:
                continue
            if composite:
                data = d.find(".//{*}graphicData")[0]
                collect(
                    data,
                    np.eye(3),
                    pair(d[0], "extent", ["cx", "cy"]),
                    [E.QName(data).localname],
                )
            else:
                mode = next(
                    E.QName(x).localname
                    for x in d[0]
                    if E.QName(x).localname.startswith("wrap")
                )
                pics.append(
                    dict(
                        mode=mode,
                        polygon=[
                            [int(pt.get(k)) / 216 for k in "xy"]
                            for pt in d.findall(".//{*}wrapPolygon/*")
                        ],
                        side=d.findtext(".//{*}align"),
                        href=rels[
                            d.find(".//{*}hlinkClick").get("{" + r.nsmap["r"] + "}id")
                        ],
                    )
                )
        prose = [
            "".join(t.text or "" for t in p.iter("{*}t")).strip()
            for p in r[0].findall("{*}p")
        ]
    assert len(pics) == (5 if sample == "gap" else 6 if composite else 3)
    pages = {}
    for engine in ["go", "js"]:
        book = out / (sample + "-" + engine + ".epub")
        if not book.exists():
            assert "--baseline" in sys.argv
            continue
        rep = json.loads(book.with_suffix(".json").read_text())
        assert not rep["messages"]
        ((f, *_),) = publication(book)[0]
        pages[engine] = engine + "/" + sample + "/" + f
        with ZipFile(book) as epub:
            epub.extractall(out / engine / sample)
            if composite and "--baseline" not in sys.argv:
                images = list(E.fromstring(epub.read(f)).iter("{*}img"))
                assert len(images) == len(pics)
                for pic, img in zip(pics, images):
                    assert sha(epub.read(urljoin(f, img.get("src")))) == pic["media"]
    if pages:
        (out / (sample + ".json")).write_text(
            json.dumps(
                dict(
                    pics=pics,
                    vectors=vectors,
                    pages=pages,
                    prose=prose,
                    docx=sha(doc.read_bytes()),
                ),
                indent=2,
            )
        )
