"""Independent DrawingML/VML audit for C08, in reading order, including tables."""
import math, re, sys, json
from pathlib import Path
from hashlib import sha256
from urllib.parse import urljoin, unquote
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from chart_audit import xml, target, RID, publication, csvfile, numbers, close
from integrity import clean

PART = "word/document.xml"
R = RID[:-2]


def content(node):
    return clean("".join(t.text or "" for t in node.iter("t")))


def resolve(z, id):
    return target(z, PART, ET.Element("ref", {RID: id}))


def box(x):
    a = x.find("off")
    b = x.find("ext")
    return [int(a.get("x")), int(a.get("y")), int(b.get("cx")), int(b.get("cy"))]


def hierarchy(root, nodes, edges):
    children = {k: [] for k in nodes}
    parents = {}
    for a, b, i in edges:
        assert a in nodes and b in nodes and b not in parents and b != root
        children[a].append((i, b))
        parents[b] = a
    levels = {root: 0}
    order = []

    def visit(k):
        for i, b in sorted(children[k]):
            assert b not in levels
            levels[b] = levels[k] + 1
            order.append(dict(parent=k, id=b, depth=levels[b], order=i, text=nodes[b]))
            visit(b)

    visit(root)
    assert len(levels) == len(nodes)
    return order


def smart(z, node):
    files = {k: resolve(z, node.get(R + k)) for k in ("dm", "lo", "qs", "cs")}
    data = xml(z, files["dm"])
    files["drawing"] = resolve(z, data.find(".//dataModelExt").get("relId"))
    shapes = {t.get("modelId"): t for t in xml(z, files["drawing"]).iter("sp")}
    points = {
        p.get("modelId"): content(p)
        for p in data.find("ptLst")
        if p.get("type", "node") in ("node", "doc")
    }
    root = next(p.get("modelId") for p in data.find("ptLst") if p.get("type") == "doc")
    links = data.find("cxnLst")
    refs = {n.get("srcId"): n.get("destId") for n in links if n.get("type") == "presOf"}
    edges = [
        (n.get("srcId"), n.get("destId"), int(n.get("srcOrd", "0")))
        for n in links
        if n.get("type", "parOf") == "parOf"
    ]
    order = hierarchy(root, points, edges)
    for p in order:
        shape = shapes[refs[p["id"]]]
        assert content(shape) == p["text"]
        p.update(presentation=refs[p["id"]], box=box(shape.find(".//xfrm")))
    assert len(shapes) == len(order)
    return dict(parts=files, layout=xml(z, files["lo"]).get("uniqueId"), nodes=order)


def image(z, n):
    file = resolve(z, n.find(".//blip").get(R + "embed"))
    return dict(file=file, hash=sha256(z.read(file)).hexdigest())


def shape(n):
    geom = n.find(".//prstGeom")
    info = dict(
        geometry=geom.get("prst") if geom is not None else "custom", text=content(n)
    )
    for k in ("headEnd", "tailEnd"):
        end = n.find(".//" + k)
        if end is not None:
            info[k] = end.get("type")
    return info


def children(z, n, scale=(1, 1), origin=(0, 0), path=""):
    if n.tag in ("wgp", "grpSp"):
        x = n.find("grpSpPr/xfrm")
        a, b, w, h = box(x)
        local = x.find("chOff")
        extent = x.find("chExt")
        new = (
            scale[0] * w / int(extent.get("cx")),
            scale[1] * h / int(extent.get("cy")),
        )
        origin = (
            origin[0] + scale[0] * a - new[0] * int(local.get("x")),
            origin[1] + scale[1] * b - new[1] * int(local.get("y")),
        )
        scale = new
    for i, t in enumerate(n):
        key = path + "/" + str(i)
        if t.tag == "grpSp":
            yield from children(z, t, scale, origin, key)
        if t.tag not in ("pic", "wsp"):
            continue
        a, b, w, h = box(t.find(".//xfrm"))
        obj = image(z, t) if t.tag == "pic" else shape(t)
        yield dict(
            path=key,
            kind=t.tag,
            box=[
                (origin[0] + a * scale[0]) / 12700,
                (origin[1] + b * scale[1]) / 12700,
                w * scale[0] / 12700,
                h * scale[1] / 12700,
            ],
            **obj
        )


def source(doc):
    with ZipFile(doc) as z:
        stream = ""
        items = []
        seen = []
        for pi, p in enumerate(xml(z, PART).find("body").iter("p"), 1):
            if any(p in obj.iter() for obj in seen):
                continue

            def walk(n):
                nonlocal stream
                if n.tag == "t":
                    stream += clean(n.text or "")
                if n.tag not in ("drawing", "pict"):
                    for t in n:
                        walk(t)
                    return
                seen.append(n)
                item = dict(p=pi, offset=len(stream), text=content(n))
                items.append(item)
                if n.tag == "pict":
                    t = n[0]
                    item.update(kind="vml", name=t.tag, id=t.get("id"), placement="vml")
                    if t.tag == "line":
                        item.update(
                            tailEnd="triangle"
                            if t.find("stroke").get("endarrow") == "block"
                            else "none"
                        )
                    return
                host = n[0]
                obj = host.find(".//graphicData")[0]
                pr = host.find("docPr")
                ext = host.find("extent")
                item.update(
                    kind=obj.tag,
                    name=pr.get("name"),
                    id=pr.get("id"),
                    placement=host.tag,
                    size=[int(ext.get(k)) / 12700 for k in ("cx", "cy")],
                )
                if obj.tag == "relIds":
                    item.update(smart(z, obj))
                elif obj.tag in ("wgp", "wpc"):
                    item["children"] = list(children(z, obj))
                elif obj.tag == "pic":
                    crop = obj.find(".//srcRect")
                    item.update(
                        image(z, obj),
                        transform=obj.find(".//xfrm").attrib,
                        crop=crop.attrib if crop is not None else {},
                    )
                elif obj.tag == "wsp":
                    item.update(shape(obj))
                    for k in ("txbx", "linkedTxbx"):
                        sub = obj.find(k)
                        if sub is not None and sub.get("id"):
                            item[k] = sub.attrib

            walk(p)
        for t in items:
            k = t.pop("offset")
            t.update(left=stream[max(0, k - 10) : k], right=stream[k : k + 10])
        return items


def output(path):
    nodes = []
    history = ""
    pages, parts, _ = publication(path)
    for file, _ in pages:
        root = ET.fromstring(parts[file][0])
        for e in root.iter():
            e.tag = e.tag.split("}")[-1]

        def visit(n):
            nonlocal history
            if n.tag in ("svg", "img") or "docx-textbox" in n.get("class", "").split():
                digest = (
                    sha256(parts[unquote(urljoin(file, n.get("src")))][0]).hexdigest()
                    if n.tag == "img"
                    else ""
                )
                nodes.append((n, len(history), digest))
                return
            history += clean(n.text or "")
            for c in n:
                visit(c)
                history += clean(c.tail or "")

        visit(root.find("body"))
    return [
        (n, history[max(0, k - 10) : k], history[k : k + 10], digest)
        for n, k, digest in nodes
    ]


def near(a, b, tol=0.02):
    assert len(a) == len(b)
    for x, y in zip(a, b):
        close(x, y, tol)


def arrows(src, svg):
    found = []
    for t in svg.iter():
        for key, attr in [("headEnd", "marker-start"), ("tailEnd", "marker-end")]:
            if not t.get(attr):
                continue
            ref = re.fullmatch(r"url\(#([^)]+)\)", t.get(attr)).group(1)
            markers = [m for m in svg.iter("marker") if m.get("id") == ref]
            assert len(markers) == 1
            marker = markers[0]
            assert marker.get("orient") == "auto"
            m = marker[0]
            if m.tag == "circle":
                kind = "oval"
            else:
                pts = numbers(m.get("points"))
                kind = {6: "triangle", 8: "stealth"}[len(pts)]
                assert pts[0] == (0 if key == "headEnd" else 10)
            found.append((key, kind))
    expected = [
        (k, s[k])
        for s in src.get("children", [src])
        for k in ("headEnd", "tailEnd")
        if k in s
    ]
    assert found == expected, (found, expected)
    return str(found)


def groups(src, svg):
    shapes = [c for c in src["children"] if c["kind"] == "wsp"]
    items = svg.findall("g")
    if src["kind"] == "wgp":
        items = [svg] + items
    assert len(shapes) == len(items)
    for n, (child, g) in enumerate(zip(shapes, items)):
        x, y, w, h = child["box"]
        near(numbers(g.get("transform", "0,0")), [x, y])
        shape = g[0]
        wanted = {
            "flowChartTerminator": "path",
            "flowChartProcess": "rect",
            "straightConnector1": "line",
            "rect": "rect",
            "ellipse": "ellipse",
            "star5": "polygon",
            "rightArrow": "path",
        }
        assert shape.tag == wanted[child["geometry"]]
        if child["text"]:
            assert clean(g.findtext("text")) == child["text"]
        if shape.tag == "rect":
            near([float(shape.get(k)) for k in ("width", "height")], [w, h])
        if shape.tag == "ellipse":
            near([float(shape.get(k)) * 2 for k in ("rx", "ry")], [w, h])
        if shape.tag == "line":
            near([float(shape.get(k)) for k in ("x1", "y1", "x2", "y2")], [0, 0, w, h])
            # Geometric attachment: the source has no stCxn/endCxn IDs.
            ax, ay, aw, ah = shapes[n - 3]["box"]
            bx, by, bw, bh = shapes[n - 2]["box"]
            near([x, y, x + w, y + h], [ax + aw, ay + ah / 2, bx, by + bh / 2])


def smart_svg(src, svg):
    groups = svg.findall("g")
    assert len(groups) == len(src["nodes"])
    # Basic block list. Do not silently accept an unsupported deeper tree.
    for node, g in zip(src["nodes"], groups):
        assert node["depth"] == 1 and clean(g.findtext("text")) == node["text"]
        r = g.find("rect")
        near(
            numbers(g.get("transform"))
            + [float(r.get(k)) for k in ("width", "height")],
            [v / 12700 for v in node["box"]],
        )
        assert g.find("text").get("text-anchor") == "middle"
        assert r.get("fill") != g.find("text").get("fill")


def compare(src, items):
    assert len(src) == 51 and len(items) == 54
    k = 0
    for i, s in enumerate(src):
        n, l, r, digest = items[k]
        assert l.endswith(s["left"]) and r.startswith(s["right"]), (i, l, r)
        txt = clean("".join(n.itertext()))
        if s["kind"] == "pic":
            assert n.tag == "img" and s["hash"] == digest
        elif "txbx" in s:
            assert src[i + 1]["linkedTxbx"] == {"id": s["txbx"]["id"], "seq": "1"}
            assert txt and txt + clean("".join(items[k + 1][0].itertext())) == s["text"]
        elif "linkedTxbx" in s:
            assert txt and not s["text"]
        elif "nodes" in s:
            smart_svg(s, n)
        else:
            assert txt == s["text"], (i, txt)
            if "children" in s:
                groups(s, n)
                assert items[k + 1][2] == r and items[k + 1][3] == next(
                    c["hash"] for c in s["children"] if c["kind"] == "pic"
                )
            if s.get("geometry") in (
                "straightConnector1",
                "bentConnector3",
                "curvedConnector3",
            ):
                w, h = s["size"]
                if s["geometry"] == "straightConnector1":
                    line = n.find("line")
                    near(
                        [float(line.get(a)) for a in ("x1", "y1", "x2", "y2")],
                        [0, 0, w, h],
                    )
                else:
                    path = n.find("path").get("d")
                    assert (" C " in path) == (s["geometry"] == "curvedConnector3")
                    pts = numbers(path)
                    near(pts[:2] + pts[-2:], [0, 0, w, h])
        yield dict(
            object=i + 1,
            id=s["id"],
            paragraph=s["p"],
            name=s["name"],
            placement=s["placement"],
            kind=s["kind"],
            dom=k,
            tag=n.tag,
            geometry=s.get("geometry", ""),
            arrows=arrows(s, n),
            text=txt,
            left=l,
            right=r,
            media=digest,
        )
        k += 1 + int("children" in s)


def overlap(a, b):
    x, y, w, h = a
    l, t, u, v = b
    return min(x + w, l + u) - max(x, l) > 1 and min(y + h, t + v) - max(y, t) > 1


def inside(a, b):
    x, y, w, h = a
    l, t, u, v = b
    return x >= l - 1 and y >= t - 1 and x + w <= l + u + 1 and y + h <= t + v + 1


def visual(s, b, allboxes, k, width):
    issues = []
    x, y, w, h = b["actual"]
    if x < -1 or x + w > width + 1 or w <= 0 or h <= 0:
        issues.append("viewport")
    if b["cell"] and not inside(b["actual"], b["cell"]):
        issues.append("cell")
    if any(overlap(b["actual"], rect) for rect in b["prose"]):
        issues.append("prose")
    if b["kind"] == "span" and b["overflow"] > 1:
        issues.append("textbox")
    for i, (t, *rect) in enumerate(b["text"]):
        if not inside(rect, b["box"]):
            issues.append("ink-bounds")
        if any(overlap(rect, z[1:]) for z in b["text"][:i]):
            issues.append("text-overlap")
    if s["kind"] == "pic":
        assert b["natural"]
        a = s["transform"]
        angle = math.radians(float(a.get("rot", 0)) / 60000)
        c = math.cos(angle)
        sn = math.sin(angle)
        fx = -1 if a.get("flipH") == "1" else 1
        fy = -1 if a.get("flipV") == "1" else 1
        near(
            numbers(b["style"]) if b["style"] != "none" else [1, 0, 0, 1, 0, 0],
            [fx * c, fx * sn, -fy * sn, fy * c, 0, 0],
            0.001,
        )
        sw, sh = s["size"]
        expected = (abs(c) * sw + abs(sn) * sh) / (abs(sn) * sw + abs(c) * sh)
        if abs(w - h * expected) > 1:
            issues.append("ratio")
        if s["crop"]:
            l, t, u, v = b["box"]
            assert b["clip"] == "hidden"
            near(
                [(x - l) / u, (y - t) / v, (l + u - x - w) / u, (t + v - y - h) / v],
                [int(s["crop"].get(q, 0)) / 1e5 for q in "ltrb"],
                0.001,
            )
        if a and not inside(b["actual"], b["parent"]):
            issues.append("transform-bounds")
    if "children" in s:
        sub = next(c for c in s["children"] if c["kind"] == "pic")
        l, t, u, v = sub["box"]
        sw, sh = s["size"]
        near(
            allboxes[k + 1]["box"],
            [x + w * l / sw, y + h * t / sh, u * w / sw, v * h / sh],
            1,
        )
    return "|".join(dict.fromkeys(issues)) or "ok"


def report(folder, out, baseline=False):
    doc = next(Path("probe").glob("C08-*.docx"))
    src = source(doc)
    (out / "word.json").write_text(json.dumps(src, ensure_ascii=False, indent=2) + "\n")
    summary = json.loads((folder / "summary.json").read_text())
    assert len(summary["results"]) == 2
    (out / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n"
    )
    views = json.loads((out / "boxes.json").read_text())
    rows = []
    geometry = []
    for engine in ("js", "go"):
        path = folder / (doc.stem + "-" + engine + ".epub")
        item = next(x for x in summary["results"] if x["engine"] == engine)
        assert (
            item["inputSha256"] == sha256(doc.read_bytes()).hexdigest()
            and item["epubSha256"] == sha256(path.read_bytes()).hexdigest()
        )
        assert item["exit"] == 0 and not item["counts"]
        entries = list(compare(src, output(path)))
        for row in entries:
            rows.append(dict(engine=engine, **row))
        for width in (320, 390, 768):
            boxes = next(
                v["b"] for v in views if v["engine"] == engine and v["width"] == width
            )
            assert len(boxes) == 54
            for s, row in zip(src, entries):
                k = row["dom"]
                b = boxes[k]
                status = visual(s, b, boxes, k, width)
                # Only compare top-level objects. Group picture layers must overlap their SVG.
                if any(
                    overlap(b["actual"], boxes[other["dom"]]["actual"])
                    for other in entries
                    if other["dom"] != k
                ):
                    status = "objects" if status == "ok" else status + "|objects"
                geometry.append(
                    dict(
                        engine=engine,
                        width=width,
                        object=row["object"],
                        name=s["name"],
                        bounds=b["actual"],
                        status=status,
                    )
                )
    csvfile(out / "objects.csv", rows)
    csvfile(out / "geometry.csv", geometry)
    bad = [r for r in geometry if r["status"] != "ok"]
    print(
        len(rows),
        len(geometry),
        len(bad),
        [(b["engine"], b["width"], b["object"], b["status"]) for b in bad][:12],
    )
    if not baseline:
        assert not bad


if __name__ == "__main__":
    report(Path(sys.argv[1]), Path(sys.argv[2]), "--baseline" in sys.argv)
