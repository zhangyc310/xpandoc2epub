"""Extract expectations from the original package and unpack trusted test EPUBs."""
import sys, json, hashlib
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
from urllib.parse import urljoin

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "oracle"))
from integrity import publication

root = Path(sys.argv[1])
doc = Path(__file__).with_name("links.docx")


def sha(data):
    return hashlib.sha256(data).hexdigest()


with ZipFile(doc) as z:
    r = E.fromstring(z.read("word/document.xml"))
    rels = {
        x.get("Id"): x.get("Target")
        for x in E.fromstring(z.read("word/_rels/document.xml.rels"))
    }
    pictures = []
    for p in r.iter("{*}p"):
        for d in p.iter("{*}drawing"):
            link = next(d.iterancestors("{*}hyperlink"), None)
            crop = d.find(".//{*}srcRect")
            t = d.find(".//{*}xfrm")
            rid = d.find(".//{*}blip").get("{" + r.nsmap["r"] + "}embed")
            size = d.find(".//{*}extent")
            pictures.append(
                dict(
                    id=d.find(".//{*}docPr").get("id"),
                    label="".join(e.text or "" for e in p.iter("{*}t")).strip(),
                    href=rels[link.get("{" + r.nsmap["r"] + "}id")]
                    if link is not None
                    else None,
                    crop=[int(crop.get(k, "0")) / 100000 for k in "ltrb"]
                    if crop is not None
                    else None,
                    angle=int(t.get("rot", "0")) / 60000,
                    flip=t.get("flipH") == "1",
                    size=[int(size.get(k)) / 9525 for k in ["cx", "cy"]],
                    media=sha(z.read(urljoin("word/document.xml", rels[rid]))),
                )
            )
assert len(pictures) == 8
pages = {}
for row in json.loads((root / "summary.json").read_text())["results"]:
    engine = row["engine"]
    book = root / ("links-" + engine + ".epub")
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
