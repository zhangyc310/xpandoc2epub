"""Run the same browser oracle against disposable copies of the verified spine."""
from pathlib import Path
import json, shutil, subprocess, sys, tempfile
from lxml import etree as E

here = Path(__file__).resolve().parent
root = Path(sys.argv[1]).resolve()
source = json.loads((root / "source.json").read_text())
clean = json.loads((root / "views.json").read_text())["rows"]
assert len(clean) == 96 and not any(r["errors"] for r in clean)
results = []
cases = [
    ("binding", "River", "a", "href", "https://example.org/wrong"),
    ("matrix", "Garden", "docx-img-crop", "style", "transform:none!important"),
    ("crop", "Mountain", "img", "style", "left:0!important"),
    ("float", "Mountain", "docx-wrap-right", "style", "float:left!important"),
    ("context", "Garden", "docx-textbox", "class", "lost-container"),
    (
        "text-overlap",
        "River",
        "docx-wrap-left",
        "style",
        "position:relative;top:180px!important",
    ),
]
for error, label, tag, attr, value in cases:
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        shutil.copy(root / "source.json", tmp)
        for engine, page in source["pages"].items():
            shutil.copytree(root / engine, tmp / engine)
            path = tmp / page
            doc = E.parse(str(path))
            img = next(i for i in doc.iter("{*}img") if i.get("alt") == label)
            node = next(
                i
                for i in [img, *img.iterancestors()]
                if E.QName(i).localname == tag or tag in i.get("class", "").split()
            )
            node.set(
                attr, (node.get(attr, "") + ";" if attr == "style" else "") + value
            )
            doc.write(str(path), encoding="utf-8")
        subprocess.run(
            ["node", str(here / "view.cjs"), str(tmp), "--baseline"], check=True
        )
        rows = json.loads((tmp / "views.json").read_text())["rows"]
        for engine in source["pages"]:
            affected = [
                r for r in rows if r["engine"] == engine and r["label"] == label
            ]
            hits = sum(error in r["errors"] for r in affected)
            results.append(
                dict(
                    engine=engine,
                    mutation=error,
                    object=label,
                    detected=hits,
                    checks=len(affected),
                )
            )
(root / "mutations.json").write_text(json.dumps(results, indent=2))
assert len(results) == 12 and all(
    r["detected"] == r["checks"] == 12 for r in results
), results
