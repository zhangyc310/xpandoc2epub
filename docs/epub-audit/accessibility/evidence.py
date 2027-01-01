"""Join saved Ace reports, XML, source locations and screenshots. No conversions."""
from audit import *
from PIL import Image, ImageChops
import difflib

base = Path(__file__).resolve().parent
old = base / "before"
new = Path(sys.argv[1]) if len(sys.argv) > 1 else base / "after"
report = new / "comparison"
report.mkdir(exist_ok=True)


def bybook(folder):
    return {
        k: read(folder / (k + ".ax.json"))["data"] for k in read(folder / "spine.json")
    }


prev, now = bybook(old), bybook(new)
images = []
for p in sorted((new / "screenshots").glob("*.png")):
    f = old / "screenshots" / p.name
    im, orig = Image.open(p), Image.open(f)
    d = ImageChops.difference(orig, im)
    images.append(
        dict(
            file=p.name,
            before=orig.size,
            after=im.size,
            identical=im.size == orig.size and not d.getbbox(),
            intersectionDiffBounds=d.getbbox(),
        )
    )
dump(report / "pixels.json", images)
books = {}
for book, pages in now.items():
    assert [p["file"] for p in pages] == [p["file"] for p in prev[book]]
    books[book] = []
    for p, q in zip(prev[book], pages):
        path = Path("unpacked") / book / p["file"]
        before, after = [
            (folder / path).read_text().splitlines(keepends=True)
            for folder in (old, new)
        ]
        delta = "".join(
            difflib.unified_diff(
                before, after, "before/" + str(path), "after/" + str(path), n=0
            )
        )
        if delta:
            (report / (book + "-" + Path(path).name + ".diff")).write_text(delta)

        def visible(page, view):
            return [
                box
                for obj, box in zip(page["objects"], view["boxes"])
                if obj["tag"] not in ["span", "div"]
                or "docx-textbox" in obj["attrs"].get("class", "")
            ]

        changed = [
            (v["width"], v["zoom"])
            for v, w in zip(p["views"], q["views"])
            if visible(p, v) != visible(q, w) or v["height"] != w["height"]
        ]
        books[book].append(
            dict(
                file=p["file"],
                changedGeometry=changed,
                changedViews=[
                    (v["width"], v["zoom"])
                    for v, w in zip(p["views"], q["views"])
                    if v != w
                ],
                changedXML=bool(delta),
            )
        )
dump(report / "changes.json", books)
for folder in [old, new]:
    rows = read(folder / "ace-findings.json")
    for r in rows:
        record = r["rule"]
        js = r["book"].endswith("-js")
        r["code"] = {
            "OPF": "writers/src/epub/epub-writer.ts"
            if js
            else "standalone/accessibility.js",
            "formula": "writers/src/shared/render-core.ts + shared/base-css.ts"
            if js
            else "standalone/clean.js + native-math.js",
            "visual-review": "Word run colors / styles / chart renderer",
            "notes": "writers/src/shared/serializer.ts",
        }[r["area"]]
        if r["area"] == "OPF":
            r["location"] = "publication"
        else:
            f = next((folder / "unpacked" / r["book"]).rglob(Path(r["file"]).name))
            tree = E.parse(str(f))
            e = tree.find("{*}body")
            cfi = (r["pointer"] or {}).get("cfi", [""])[0]
            try:
                for step in cfi.split("/")[2:]:
                    n = int(re.match("[0-9]+", step).group())
                    e = e[n // 2 - 1]
                if not re.match("<" + name(e) + r"(?:\s|>)", r["element"]):
                    raise ValueError()
                r["xpath"] = tree.getpath(e)
                if r["area"] == "formula":
                    math = next(e.iter("{*}math"), None)
                    if math is not None:
                        rows2 = [
                            x
                            for x in read(folder / "math.json")
                            if x["book"] == r["source"]
                            and x[("js" if js else "go") + "_file"]
                            == str(f.relative_to(folder / "unpacked" / r["book"]))
                            and x[("js" if js else "go") + "_status"] == "structured"
                        ]
                        if len(rows2) == len(list(tree.iter("{*}math"))):
                            row = rows2[list(tree.iter("{*}math")).index(math)]
                            r["location"] = {
                                k: row[k] for k in ["story", "index", "p", "ref"]
                            }
                    elif r["source"] == "fallbacks":
                        preview = next(
                            (
                                n
                                for n in [e, *e.iterancestors()]
                                if n.get("data-math-status") == "preview"
                            ),
                            None,
                        )
                        if preview is not None:
                            r["location"] = {
                                "preview": tree.xpath(
                                    '//*[@data-math-status="preview"]'
                                ).index(preview)
                                + 1
                            }
                elif r["area"] == "notes":
                    r["location"] = e.get("id")
                else:
                    t = clean("".join(e.itertext()))
                    r["context"] = t[:120]
                    with ZipFile(next(Path("probe").glob(r["source"] + ".docx"))) as z:
                        root = E.fromstring(z.read("word/document.xml"))
                        matches = [
                            root.getroottree().getpath(x)
                            for x in root.iter("{*}p")
                            if t
                            and locate.norm(t)
                            in locate.norm(
                                "".join(y.text or "" for y in x.iter("{*}t"))
                            )
                        ]
                        if len(matches) != 1:
                            parent = next(
                                (n for n in e.iterancestors() if name(n) == "p"), None
                            )
                            if parent is not None:
                                full = locate.norm("".join(parent.itertext()))
                                matches = [
                                    root.getroottree().getpath(x)
                                    for x in root.iter("{*}p")
                                    if full
                                    and full
                                    == locate.norm(
                                        "".join(y.text or "" for y in x.iter("{*}t"))
                                    )
                                ]
                        if len(matches) == 1:
                            r["location"] = matches[0]
            except (ValueError, IndexError, AttributeError, TypeError):
                pass
            if not r.get("location"):
                r["location"] = "unresolved"
        r["review"] = (
            "withheld claim"
            if record.startswith("metadata-")
            else "manual review"
            if record == "color-contrast"
            else "check keyboard or semantics"
        )
    dump(report / ("before-ace.json" if folder == old else "after-ace.json"), rows)
    print(
        folder,
        len(rows),
        "unresolved",
        sum(r["location"] == "unresolved" for r in rows),
    )
