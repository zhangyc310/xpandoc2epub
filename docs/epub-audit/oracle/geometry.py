"""Independent model and output checks for geometry/ports and geometry/tiles."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile
from lxml import etree as E
from PIL import Image
from integrity import publication
from word_geometry import chart, measure
import numpy as np
import json, sys, re, subprocess, copy
from urllib.parse import urljoin

here = Path(__file__).resolve().parent
src = here.parent / "geometry"
out = Path(sys.argv[1])
baseline = "--before" in sys.argv
read = lambda name: json.loads((out / name).read_text())


def xml(z, key):
    return E.fromstring(z.read(key))


def attr(n, k):
    return next(v for a, v in n.attrib.items() if E.QName(a).localname == k)


def xy(t, name, keys):
    return np.array([int(t.find("{*}" + name).get(k)) for k in keys])


with ZipFile(src / "ports.docx") as z:
    doc = xml(z, "word/document.xml")
    rels = {
        r.get("Id"): r.get("Target") for r in xml(z, "word/_rels/document.xml.rels")
    }
    model = xml(
        z, urljoin("word/document.xml", rels[attr(doc.find(".//{*}relIds"), "dm")])
    )
    assert model.find(".//{*}dataModelExt") is None
    names = {
        p.get("modelId"): ("".join(p.itertext()).strip(), p.get("type", "node"))
        for p in model.find("{*}ptLst")
    }
    edges = []
    for c in model.find("{*}cxnLst"):
        if c.get("type", "parOf") != "parOf":
            continue
        a, b = c.get("srcId"), c.get("destId")
        if names[a][1] == "doc":
            root = b
            continue
        edges.append((a, b, int(c.get("srcOrd"))))
    lines = [
        names[a][0] + (" 的助理是 " if names[b][1] == "asst" else " 下设 ") + names[b][0]
        for a, b, _ in sorted(edges, key=lambda e: (e[0] != root, e[2]))
    ]
    canvas = doc.find(".//{*}wpc")
    shapes = {s.find("{*}cNvPr").get("id"): s for s in canvas.iter("{*}wsp")}
nodes = {}
for i, s in shapes.items():
    if s.find("{*}cNvCnPr") is not None:
        continue
    t = s.find(".//{*}xfrm")
    pos, size = xy(t, "off", "xy"), xy(t, "ext", ["cx", "cy"])
    if s.getparent() != canvas:
        g = s.getparent().find("{*}grpSpPr/{*}xfrm")
        scale = xy(g, "ext", ["cx", "cy"]) / xy(g, "chExt", ["cx", "cy"])
        pos = xy(g, "off", "xy") + (pos - xy(g, "chOff", "xy")) * scale
        size = size * scale
    nodes[i] = ("".join(s.itertext()).strip(), np.r_[pos, size] / 12700)


def port(c):
    x, y, w, h = nodes[c.get("id")][1]
    return np.array(
        [(x + w / 2, y), (x, y + h / 2), (x + w / 2, y + h), (x + w, y + h / 2)][
            int(c.get("idx"))
        ]
    )


paths = {}
for i, s in shapes.items():
    if i in nodes:
        continue
    a, b = [port(s.find(".//{*}" + k)) for k in ["stCxn", "endCxn"]]
    preset = s.find(".//{*}prstGeom").get("prst")
    x, y = (a + b) / 2
    assert s.find(".//{*}tailEnd").get("type") == "triangle"
    paths[i] = {
        "curvedConnector2": ("MC", [a, [x, a[1]], [b[0], y], b]),
        "bentConnector2": ("MLL", [a, [b[0], a[1]], b]),
        "straightConnector1": ("line", [a, b]),
    }[preset]


def nums(v):
    return list(map(float, re.findall(r"-?\d+(?:\.\d+)?", v)))


def check(svg):
    result = {}
    actual = []
    for g in svg.findall("{*}g"):
        t = nums(g.get("transform"))
        m = np.array(t if len(t) == 6 else [1, 0, 0, 1, *t]).reshape(3, 2)
        for el in g:
            if E.QName(el).localname == "text":
                r = g.find("{*}rect")
                box = [*m[2], float(r.get("width")), float(r.get("height"))]
                matches = [
                    i
                    for i, (label, expected) in nodes.items()
                    if label == el.text and np.allclose(box, expected, atol=0.02)
                ]
                assert len(matches) == 1 and matches[0] not in result
                result[matches[0]] = box
            if el.get("marker-end"):
                if el.get("d"):
                    kind = "".join(re.findall("[A-Za-z]", el.get("d")))
                    pts = nums(el.get("d"))
                elif E.QName(el).localname == "line":
                    kind = "line"
                    pts = [float(el.get(k)) for k in ("x1", "y1", "x2", "y2")]
                else:
                    continue
                marker = svg.find(
                    ".//{*}marker[@id='" + el.get("marker-end")[5:-1] + "']"
                )
                if (
                    marker is None
                    or marker.get("orient") != "auto"
                    or el.get("marker-start")
                ):
                    continue
                actual.append((kind, np.array(pts).reshape(-1, 2) @ m[:2] + m[2]))
    for i, (kind, points) in paths.items():
        hits = [
            p
            for k, p in actual
            if k == kind
            and p.shape == np.shape(points)
            and np.allclose(p, points, atol=0.02)
        ]
        result[i] = hits[0].tolist() if len(hits) == 1 else False
    return result


report = {
    "expected": {
        "edges": lines,
        "paths": {i: [k, np.array(p).tolist()] for i, (k, p) in paths.items()},
    }
}
website = "--site" in sys.argv
for e in (["site","js","go"] if website else ["go", "js"]):
    book = out / ("ports-" + e + ".epub")
    ((page, *_),) = publication(book)[0]
    with ZipFile(book) as z:
        z.extractall(out / e / "ports")
        tree = xml(z, page)
        if website:
            (out / f"ports-{e}.xhtml").write_bytes(E.tostring(tree, encoding="UTF-8"))
        if not baseline:
            package = xml(z, next(n for n in z.namelist() if n.endswith(".opf")))
            assert package.findtext(".//{*}language") == "zh-CN", e
    (out / (e + ".page")).write_text(e + "/ports/" + page)
    svg = list(tree.iter("{*}svg"))[-1]
    data = check(svg)
    prose = "".join(
        tree.find("{*}body").xpath(
            './/*[local-name()="p"]//text()[not(ancestor::*[local-name()="svg"])]'
        )
    ).strip()
    data["model"] = prose == "；".join(lines)
    if not baseline:
        org, canvas_svg = tree.findall(".//{*}svg")
        data["model"] = not prose and org.findtext("{*}desc") == "；".join(lines)
        report.setdefault("word", {})[e] = chart(org)
        for element, attribute, value in [
            ("rect", "x", "0"),
            ("path", "d", "M0,0 L1,1"),
        ]:
            shifted = copy.deepcopy(org)
            shifted.find(".//{*}" + element).set(attribute, value)
            try:
                chart(shifted)
            except AssertionError:
                continue
            raise AssertionError(f"{e} undetected shifted {element}")
    report[e] = data
    if not baseline:
        assert all(data.values()) and len(data) == 9, data
        bad = copy.deepcopy(svg)
        path = bad.find(".//{*}g/{*}path")
        path.set("d", path.get("d").rsplit(",", 1)[0] + ",0")
        assert not check(bad)["110"]
        data["displacedDetected"] = True
(out / "ports.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
if website:
    assert not baseline
    summary=read("summary.json")
    assert not read("ports-site.json")["messages"]
    summary["results"]=[r for r in summary["results"] if r["engine"]!="site"]
    summary["results"].append(dict(sample="ports", engine="site",
        inputSha256=sha256((src/"ports.docx").read_bytes()).hexdigest(),
        epubSha256=sha256((out/"ports-site.epub").read_bytes()).hexdigest(),
        exit=0, counts={}))
    (out/"summary.json").write_text(json.dumps(summary, indent=2)+"\n")
    subprocess.run(["node", here / "geometry-view.cjs", out,"--site"],check=True)
    rows=read("bounds.json")
    assert len(rows)==36 and all(not r["errors"] for r in rows), [r for r in rows if r["errors"]][:1]
    sys.exit(0)
subprocess.run(["node", here / "geometry-view.cjs", out], check=True)
tiles = read("tiles.json")["pics"]
pixels = []
for row in read("bounds.json"):
    e, w, z = row["engine"], row["width"], row["zoom"]
    if row["errors"]:
        print(e, w, z, row["sample"], row["errors"])
    if row["sample"] != "tiles" or (w, z) not in [(320, 200), (390, 100)]:
        continue
    im = Image.open(out / f"tiles-{e}-{w}.png").convert("RGB")
    for i, p in enumerate(tiles):
        s = row["scenes"][i // 3]
        quad = np.array(p["corners"]) * [s["width"], s["height"]] + [
            s["left"],
            s["top"],
        ]
        for k, color in enumerate(
            [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0)]
        ):
            x, y = np.floor(0.82 * quad[k] + 0.18 * quad.mean(axis=0)).astype(int)
            actual = im.getpixel((int(x), int(y)))
            pixels.append(
                dict(
                    engine=e,
                    width=w,
                    tile=i,
                    corner=k,
                    xy=[int(x), int(y)],
                    actual=actual,
                    expected=color,
                    ok=bool(max(abs(np.array(actual) - color)) < 55),
                )
            )
(out / "pixels.json").write_text(json.dumps(pixels))
print(len(pixels), [r for r in pixels if not r["ok"]][:4])
assert len(pixels) == 96 and all(p["ok"] for p in pixels)
bounds = read("bounds.json")
assert len(bounds) == 48 and (baseline or all(not r["errors"] for r in bounds))
if not baseline:
    rows = measure(out)
    assert max(max(row[4:]) for row in rows) < 0.2
    (out / "word-corners.json").write_text(json.dumps(rows, indent=1))
    import tempfile, shutil

    detections = []
    for fault, index, flag in [("reverse", 3, "corners"), ("swap", "v0", "stack")]:
        with tempfile.TemporaryDirectory() as temp:
            work = Path(temp)
            shutil.copy(out / "tiles.json", work)
            for engine, page in read("tiles.json")["pages"].items():
                shutil.copytree(out / engine / "tiles", work / engine / "tiles")
                tree = E.parse(str(work / page))
                if fault == "reverse":
                    # Canvas picture 21 has exactly R(25) Fv and no parent rotation.
                    frame = list(tree.iter("{*}img"))[3].getparent()
                    frame.set(
                        "style",
                        frame.get("style", "")
                        + ";transform:scaleY(-1) rotate(25deg)!important",
                    )
                else:
                    overlay = next(
                        n
                        for n in tree.iter("{*}svg")
                        if "docx-composite-overlay" in n.get("class", "")
                    )
                    overlay.getprevious().addprevious(overlay)
                tree.write(str(work / page), encoding="utf-8")
            run = subprocess.run(
                ["node", here.parent / "composite/view.cjs", work, "--tiles"]
            )
            rows = json.loads((work / "views.json").read_text())["rows"]
            for row in rows:
                want = row["i"] == index
                assert (flag in row["errors"]) == want and bool(
                    row["errors"]
                ) == want, row
            assert run.returncode == 1
            detections.append(
                dict(
                    fault=fault,
                    hits=sum(bool(r["errors"]) for r in rows),
                    total=len(rows),
                )
            )
    (out / "injections.json").write_text(json.dumps(detections))
