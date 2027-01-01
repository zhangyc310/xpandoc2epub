"""Extract expectations from the original package and unpack trusted test EPUBs."""
import sys, json, hashlib
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
from urllib.parse import urljoin

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "oracle"))
from integrity import publication

root = Path(sys.argv[1])
doc = Path(__file__).parent / (
    "wrap/wrap.docx" if "--wrap" in sys.argv else "float.docx"
)


def sha(data):
    return hashlib.sha256(data).hexdigest()


with ZipFile(doc) as z:
    r = E.fromstring(z.read("word/document.xml"))
    rels = {
        x.get("Id"): x.get("Target")
        for x in E.fromstring(z.read("word/_rels/document.xml.rels"))
    }
    pictures = []
    for d in r.iter("{*}drawing"):
        if next(d.iterancestors("{*}Fallback"), None) is not None:
            continue
        if d.find("./*/{*}graphic/{*}graphicData/{*}pic") is None:
            continue
        p = next(d.iterancestors("{*}p"))
        link = d.find("./*/{*}docPr/{*}hlinkClick")
        anchor = d.find("{*}anchor")
        box = next(d.iterancestors("{*}txbxContent"), None)
        crop = d.find(".//{*}srcRect")
        t = d.find(".//{*}xfrm")
        rid = d.find(".//{*}blip").get("{" + r.nsmap["r"] + "}embed")
        size = d.find(".//{*}extent")
        pictures.append(
            dict(
                id=d.find(".//{*}docPr").get("id"),
                label=d.find(".//{*}docPr").get("descr"),
                context="".join(e.text or "" for e in p.iter("{*}t")).strip(),
                href=rels[link.get("{" + r.nsmap["r"] + "}id")]
                if link is not None
                else None,
                crop=[int(crop.get(k, "0")) / 100000 for k in "ltrb"]
                if crop is not None
                else None,
                angle=int(t.get("rot", "0")) / 60000,
                side=anchor.findtext("{*}positionH/{*}align")
                if anchor is not None
                else None,
                nested=box is not None,
                vertical=t.get("flipV") == "1",
                flip=t.get("flipH") == "1",
                size=[int(size.get(k)) / 9525 for k in ["cx", "cy"]],
                media=sha(z.read(urljoin("word/document.xml", rels[rid]))),
            )
        )
assert len(pictures) == 4 and sum(p["nested"] for p in pictures) == 1
pages = {}
for row in json.loads((root / "summary.json").read_text())["results"]:
    engine = row["engine"]
    book = root / (doc.stem + "-" + engine + ".epub")
    assert (
        sha(doc.read_bytes()) == row["inputSha256"]
        and sha(book.read_bytes()) == row["epubSha256"]
    )
    assert (
        not row["exit"]
        and not json.loads(book.with_suffix(".json").read_text())["messages"]
    )
    spine, _, _ = publication(book)
    assert len(spine) == 1
    f = spine[0][0]
    pages[engine] = engine + "/" + f
    with ZipFile(book) as z:
        z.extractall(root / engine)
        images = list(E.fromstring(z.read(f)).iter("{*}img"))
        assert len(images) == len(pictures)
        for s, img in zip(pictures, images):
            assert sha(z.read(urljoin(f, img.get("src")))) == s["media"]
(root / "source.json").write_text(
    json.dumps(dict(pictures=pictures, pages=pages), indent=2)
)
