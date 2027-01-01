"""Independent comparison for Objects.docx and joined math/chart evidence."""
import csv, json, sys, re
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from urllib.parse import urljoin
from integrity import publication

folder = Path(sys.argv[1])
baseline = "--baseline" in sys.argv
digest = lambda b: sha256(b).hexdigest()
rid = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
src = folder / "Objects.docx"
for suite in ("math", "books"):
    info = json.loads((folder / suite / "summary.json").read_text())
    assert info["wasm"] == digest(Path("dist/pandoc.wasm").read_bytes())
    for item in info["results"]:
        assert not item["counts"] and not item["exit"]
        if item["sample"] == "Objects":
            assert digest(src.read_bytes()) == item["inputSha256"]
        epub = folder / suite / (item["sample"] + "-" + item["engine"] + ".epub")
        assert digest(epub.read_bytes()) == item["epubSha256"]

objects = []
with ZipFile(src) as z:
    rel = {
        r.get("Id"): r.get("Target")
        for r in ET.fromstring(z.read("word/_rels/document.xml.rels"))
    }
    for i, p in enumerate(
        ET.fromstring(z.read("word/document.xml")).findall(".//{*}p")
    ):
        # The sole choice in this fixture explicitly requires an unsupported namespace.
        alt = p.find(".//{*}AlternateContent")
        node = p if alt is None else alt.find("{*}Fallback")
        ole = node.find(".//{*}OLEObject")
        image = node.find(".//{*}imagedata")
        path = rel[image.get(rid)] if image is not None else ""
        sha = digest(z.read("word/" + path)) if path else ""
        a, b = [x.text for x in p.findall(".//{*}t")]
        objects.append((a, b, rel[ole.get(rid)], path, sha, ole.get("Type")))
assert len(objects) == 7


def evaluate(xml, media):
    root = ET.fromstring(xml)
    results = []
    for a, b, target, path, sha, kind in objects:
        hits = [p for p in root.findall(".//{*}p") if a in "".join(p.itertext())]
        if len(hits) != 1:
            results.append("anchor")
            continue
        p = hits[0]
        text = "".join(p.itertext())
        images = p.findall(".//{*}img")
        markup = ET.tostring(p, encoding="unicode")
        if "structured" in markup or p.find(".//{*}math") is not None:
            result = "false-structure"
        elif not sha:
            label = "Linked" if kind == "Link" else "Embedded"
            result = (
                "diagnostic"
                if not images and text == f"{a}[{label} object preview unavailable]{b}"
                else "silent"
            )
        elif (
            len(images) != 1
            or not (markup.index(a) < markup.index(":img ") < markup.index(b))
            or text != a + b
        ):
            result = "placement"
        else:
            ref = images[0].get("src")
            result = (
                "missing"
                if ref not in media
                else "preview"
                if digest(media[ref]) == sha
                else "swap"
            )
        results.append(result)
    return results


actual = {}
tests = []
for engine in ("js", "go"):
    book = folder / "books" / ("Objects-" + engine + ".epub")
    pages, parts, _ = publication(book)
    with ZipFile(book) as z:
        file = next(n for n in z.namelist() if n.endswith("/ch001.xhtml"))
        xml = z.read(file).decode()
        refs = re.findall(r'<img [^>]*src="([^"]+)"', xml)
        assert len(refs) == 5
        media = {r: z.read(urljoin(file, r)) for r in refs}
    actual[engine] = evaluate(xml, media)
    if baseline:
        continue
    assert all(v in ("preview", "diagnostic") for v in actual[engine])
    x, y = refs[:2]
    for expected, copy, data in [
        (
            "swap",
            xml.replace(x, "TEMP", 1).replace(y, x, 1).replace("TEMP", y, 1),
            media,
        ),
        ("missing", xml, {k: v for k, v in media.items() if k != y}),
        (
            "false-structure",
            xml.replace("<img ", '<img data-math-status="structured" ', 1),
            media,
        ),
    ]:
        found = evaluate(copy, data)
        indices = [i for i, v in enumerate(found) if v != actual[engine][i]]
        assert indices == (
            [0, 1] if expected == "swap" else [1] if expected == "missing" else [0]
        )
        assert all(found[i] == expected for i in indices)
        tests.append([engine, expected, indices])
if not baseline:
    (folder / "injections.json").write_text(json.dumps(tests, indent=2))
for base, count in [(folder, 5), (folder / "fallback", 9)]:
    views = json.loads((base / "views/layout.json").read_text())["results"]
    assert {(v["e"], v["width"], v["scale"]) for v in views} == {
        (e, w, s)
        for e in ("js", "go")
        for w in (320, 390, 768)
        for s in (100, 125, 150, 200)
    }
    assert all(
        not v["errors"] and sum("image" in b for b in v["boxes"]) == count
        for v in views
    )
rows = []
for i, (a, b, target, path, sha, kind) in enumerate(objects):
    js, go = (actual[e][i] for e in ("js", "go"))
    verdict = (
        "失败"
        if js != go or js not in ("diagnostic", "preview")
        else "预览"
        if sha
        else "明确失败"
    )
    rows.append(
        [
            "Objects",
            f"word/document.xml p{i+1} {a}…{b}",
            target + " " + path + " " + sha,
            js,
            go,
            verdict,
            "按段锚点和图片哈希核对" if sha else "无缓存或预览，需提示",
            "books/Objects-{js,go}.epub",
        ]
    )
for r in csv.DictReader((folder / "formulas.csv").open()):
    rows.append(
        [
            r["book"],
            r["source"] + " " + r["story"] + " p" + r["p"] + " #" + r["index"],
            r["target"] + " " + r["expected"],
            r["js_status"],
            r["go_status"],
            r["verdict"],
            r["kind"] + " " + r["anchor"],
            "formulas.csv",
        ]
    )
    assert r["verdict"] == "ok"
charts = list(csv.DictReader((folder / "workbooks/segments.csv").open()))
for j, g in zip(charts[:7], charts[7:]):
    assert j["chart"] == g["chart"] and j["visual"] == g["visual"] == "ok"
    rows.append(
        [
            "C09-图表",
            "word/document.xml p" + j["wordParagraph"],
            j["title"],
            j["kind"],
            g["kind"],
            "ok",
            "源工作表、缓存和 SVG 点位",
            "workbooks/segments.csv",
        ]
    )
assert len(rows) == 109
with (folder / "objects.csv").open("w") as f:
    writer = csv.writer(f, lineterminator="\n")
    writer.writerow(["样本", "定位", "原稿依据", "JS", "Go", "判定", "原因", "证据（相对阶段目录）"])
    writer.writerows(rows)
print(actual, tests)
