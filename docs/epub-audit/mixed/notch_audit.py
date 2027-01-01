"""Derive solid spans from the actual alpha channel and polygons from Word."""
from pathlib import Path
from zipfile import ZipFile
import sys, json, hashlib, io
from urllib.parse import urljoin
from PIL import Image
from lxml import etree as E

base = Path(__file__).resolve().parent
sys.path.insert(0, str(base.parent / "oracle"))
from integrity import publication

root = Path(sys.argv[1])
items = []
pages = {}
with ZipFile(base / "notch.docx") as z:
    r = E.fromstring(z.read("word/document.xml"))
    rels = {
        e.get("Id"): e.get("Target")
        for e in E.fromstring(z.read("word/_rels/document.xml.rels"))
    }
    for anchor in r.iter("{*}anchor"):
        rid = anchor.find(".//{*}blip").get("{" + r.nsmap["r"] + "}embed")
        raw = z.read(urljoin("word/document.xml", rels[rid]))
        alpha = Image.open(io.BytesIO(raw)).convert("RGBA").getchannel("A")
        width, height = alpha.size
        bands = []
        for y in range(height):
            span = alpha.crop((0, y, width, y + 1)).getbbox()
            assert span and alpha.crop((span[0], y, span[2], y + 1)).getextrema() == (
                255,
                255,
            )
            x = [span[0] / width, span[2] / width]
            if not bands or x != bands[-1][:2]:
                bands.append(x + [y / height, 0])
            bands[-1][-1] = (y + 1) / height
        assert len(bands) == 3
        poly = [
            [int(p.get(k)) / 216 for k in "xy"]
            for p in anchor.findall(".//{*}wrapPolygon/*")
        ]
        items.append(
            dict(
                side=anchor.findtext(".//{*}align"),
                bands=bands,
                polygon=poly,
                sha=hashlib.sha256(raw).hexdigest(),
            )
        )
assert len(items) == 2
for engine in ["go", "js"]:
    book = root / f"notch-{engine}.epub"
    assert not json.loads(book.with_suffix(".json").read_text())["messages"]
    ((f, *_),) = publication(book)[0]
    pages[engine] = engine + "/" + f
    with ZipFile(book) as epub:
        epub.extractall(root / engine)
        images = list(E.fromstring(epub.read(f)).iter("{*}img"))
        assert len(images) == 2
        for row, img in zip(items, images):
            assert (
                row["sha"]
                == hashlib.sha256(epub.read(urljoin(f, img.get("src")))).hexdigest()
            )
(root / "source.json").write_text(json.dumps(dict(items=items, pages=pages), indent=2))
