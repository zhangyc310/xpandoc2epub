"""One fault per temporary publication, with unchanged control evidence."""
from pathlib import Path
from zipfile import ZipFile
import tempfile, sys, shutil, subprocess, json
from lxml import etree as E

base = Path(__file__).resolve().parent
oracle = base.parent / "composite"
root = Path(sys.argv[1]).resolve()
results = []
assert all(
    not r["errors"] for r in json.loads((root / "views.json").read_text())["rows"]
)
for sample, idx, fault in [
    ("mix", "v0", "stack"),
    ("mix", "v2", "geometry"),
    ("mix", "v2", "arrow"),
    ("contour", 0, "polygon"),
]:
    with tempfile.TemporaryDirectory() as name:
        d = Path(name)
        src = root / (sample + ".json")
        shutil.copy(src, d)
        for engine, page in json.loads(src.read_text())["pages"].items():
            shutil.copytree(root / engine / sample, d / engine / sample)
            f = d / page
            doc = E.parse(str(f))
            if fault == "stack":
                layer = next(
                    x
                    for x in doc.iter("{*}svg")
                    if "docx-composite-overlay" in x.get("class", "")
                )
                photo = layer.getprevious()
                photo.addprevious(layer)
            elif fault == "polygon":
                host = next(
                    x for x in doc.iter() if "docx-wrap-left" in x.get("class", "")
                )
                host.set(
                    "style",
                    host.get("style", "")
                    + ";shape-outside:polygon(0% 0%,0% 100%,100% 100%,100% 0%,0% 0%)!important",
                )
            else:
                line = next(doc.iter("{*}line"))
                if fault == "arrow":
                    del line.attrib["marker-end"]
                else:
                    left, right = line.get("x1"), line.get("x2")
                    line.set("x1", right)
                    line.set("x2", left)
                    top, bottom = line.get("y1"), line.get("y2")
                    line.set("y1", bottom)
                    line.set("y2", top)
            doc.write(str(f), encoding="UTF-8")
        subprocess.run(
            ["node", str(oracle / "view.cjs"), name, "--mixed", "--baseline"],
            check=True,
        )
        rows = json.loads((d / "views.json").read_text())["rows"]
        for engine in ["go", "js"]:
            target = [r for r in rows if r["engine"] == engine and r["i"] == idx]
            results.append(
                dict(
                    engine=engine,
                    fault=fault,
                    count=len(target),
                    hits=sum(fault in r["errors"] for r in target),
                )
            )
for engine in ["go", "js"]:
    with tempfile.TemporaryDirectory() as name:
        d = Path(name)
        for ext in ["json", "epub"]:
            for src in root.glob("*-*." + ext):
                shutil.copy(src, d)
        book = root / ("mix-" + engine + ".epub")
        page = json.loads((root / "mix.json").read_text())["pages"][engine].split(
            "/", 2
        )[2]
        with ZipFile(book) as z, ZipFile(d / book.name, "w") as o:
            for item in z.infolist():
                data = z.read(item)
                if item.filename == page:
                    tree = E.fromstring(data)
                    a, b = list(tree.iter("{*}img"))[:2]
                    first, second = a.get("src"), b.get("src")
                    assert first != second
                    a.set("src", second)
                    b.set("src", first)
                    data = E.tostring(tree)
                o.writestr(item, data)
        p = subprocess.run(
            [sys.executable, str(oracle / "source.py"), name, "--mixed"],
            capture_output=True,
            text=True,
        )
        assert (
            p.returncode and 'pic["media"]' in p.stderr and "AssertionError" in p.stderr
        ), p.stderr
        results.append(dict(engine=engine, fault="media-swap", hits=1, count=1))
(root / "mutations.json").write_text(json.dumps(results, indent=2))
assert all(
    r["hits"] == r["count"] == (1 if r["fault"] == "media-swap" else 12)
    for r in results
), results
