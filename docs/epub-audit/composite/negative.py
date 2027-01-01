"""Mutate only temporary extracted chapters. Require the named failures on both engines."""
from pathlib import Path
import sys, subprocess, tempfile, shutil, json
from lxml import etree as E

root = Path(sys.argv[1]).resolve()
cases = [
    ("layers", 0, "docx-composite-frame", "transform:none", "corners"),
    ("layers", 1, "img", "left:0", "crop"),
    ("layers", 2, "docx-composite-frame", "copy-previous-frame", "collision"),
    ("layers", 4, "docx-composite-frame", "top:1%", "corners"),
    ("flow", 0, "docx-wrap-left", "shape-outside:none", "wrap"),
    ("flow", 1, "docx-wrap-right", "position:relative;top:215px", "prose"),
    ("flow", 2, "docx-wrap-block", "text-align:left", "block"),
]
rows = []
with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    for sample in ["layers", "flow"]:
        source = root / (sample + ".json")
        shutil.copy(source, d)
        for engine, page in json.loads(source.read_text())["pages"].items():
            shutil.copytree(root / engine / sample, d / engine / sample)
            doc = E.parse(str(d / page))
            for name, i, cls, change, error in cases:
                if name != sample:
                    continue
                image = list(doc.iter("{*}img"))[i]
                node = (
                    image
                    if cls == "img"
                    else next(
                        n
                        for n in image.iterancestors()
                        if cls in n.get("class", "").split()
                    )
                )
                if change == "copy-previous-frame":
                    previous = list(doc.iter("{*}img"))[i - 1].getparent()
                    node.attrib.update(dict(previous.attrib))
                    continue
                node.set("style", node.get("style", "") + ";" + change + "!important;")
            doc.write(str(d / page), encoding="UTF-8")
    subprocess.run(
        ["node", str(Path(__file__).with_name("view.cjs")), tmp, "--baseline"],
        check=True,
    )
    measured = json.loads((d / "views.json").read_text())["rows"]
    for sample, i, cls, change, error in cases:
        for engine in ["go", "js"]:
            target = [
                r
                for r in measured
                if (r["engine"], r["sample"], r["i"]) == (engine, sample, i)
            ]
            rows.append(
                dict(
                    sample=sample,
                    engine=engine,
                    index=i,
                    fault=change,
                    expected=error,
                    hits=sum(error in r["errors"] for r in target),
                    total=len(target),
                )
            )
(root / "mutations.json").write_text(json.dumps(rows, indent=2))
assert all(r["hits"] == r["total"] == 12 for r in rows), [
    r for r in rows if r["hits"] != 12
]
