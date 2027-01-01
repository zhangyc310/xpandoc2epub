"""Audit Word orgChart and branching canvas against both published SVGs."""
from drawing_audit import (
    Path,
    sys,
    json,
    sha256,
    ZipFile,
    PART,
    R,
    xml,
    resolve,
    content,
    box,
    hierarchy,
    output,
    numbers,
    near,
    source,
    compare,
    visual,
    inside,
    overlap,
    csvfile,
)
from PIL import Image
from copy import deepcopy
from io import BytesIO
import math, re

HERE = Path(__file__).resolve().parents[1] / "relations"
DOC = HERE / "graph.docx"
C08 = next(Path("probe").glob("C08-*.docx"))


def point(node, idx):
    assert 0 <= idx <= 3
    x, y, w, h = node["box"]
    return [[x + w / 2, y], [x, y + h / 2], [x + w / 2, y + h], [x + w, y + h / 2]][idx]


def model(doc):
    with ZipFile(doc) as z:
        body = xml(z, PART)
        dm = xml(z, resolve(z, body.find(".//relIds").get(R + "dm")))
        tree = xml(z, resolve(z, dm.find(".//dataModelExt").get("relId")))
        shapes = {s.get("modelId"): s for s in tree.iter("sp")}
        links = dm.find("cxnLst")

        def shape(id):
            refs = [
                shapes[c.get("destId")]
                for c in links
                if c.get("type") == "presOf"
                and c.get("srcId") == id
                and c.get("destId") in shapes
            ]
            assert len(refs) == 1
            return refs[0]

        pts = {
            p.get("modelId"): p
            for p in dm[0]
            if p.get("type", "node") in ("doc", "node", "asst")
        }
        root = next(i for i, p in pts.items() if p.get("type") == "doc")
        rels = {c.get("destId"): c for c in links if c.get("type", "parOf") == "parOf"}
        assert len(rels) == len(pts) - 1
        order = hierarchy(
            root,
            {i: content(p) for i, p in pts.items()},
            [(c.get("srcId"), i, int(c.get("srcOrd"))) for i, c in rels.items()],
        )
        nodes = {}
        edges = []
        for n in order:
            i = n["id"]
            s = shape(i)
            assert n["text"] == content(s) and n["text"]
            nodes[i] = dict(
                **n, role=pts[i].get("type", "node"), box=box(s.find("spPr/xfrm"))
            )
            if n["parent"] == root:
                continue
            c = rels[i]
            s = shape(c.get("parTransId"))
            x, y, w, h = box(s.find("spPr/xfrm"))
            path = s.find(".//path")
            assert [v.tag for v in path] == ["moveTo"] + ["lnTo"] * (len(path) - 1)
            line = [[x + int(p.get("x")), y + int(p.get("y"))] for p in path.iter("pt")]
            for id, end in [(n["parent"], line[0]), (i, line[-1])]:
                l, t, u, v = nodes[id]["box"]
                X, Y = end
                assert l - 2 <= X <= l + u + 2 and t - 2 <= Y <= t + v + 2
                assert min(abs(X - l), abs(X - l - u), abs(Y - t), abs(Y - t - v)) <= 2
            edges.append(
                dict(id=c.get("modelId"), start=n["parent"], end=i, points=line)
            )
        assert (
            len(nodes) == 5 and max(n["depth"] for n in order) == 3 and len(edges) == 4
        )
        flow = {}
        arcs = []
        for s in body.find(".//wpc").findall("wsp"):
            i = s.find("cNvPr").get("id")
            cn = s.find("cNvCnPr")
            if cn is None:
                assert i not in flow and s.find(".//prstGeom").get("prst") == "rect"
                flow[i] = dict(id=i, text=content(s), box=box(s.find("spPr/xfrm")))
            else:
                a, b = cn.find("stCxn"), cn.find("endCxn")
                assert s.find(".//tailEnd").get("type") == "triangle"
                xf = s.find("spPr/xfrm")
                x, y, w, h = box(xf)
                left, right = (
                    (x + w, x) if xf.get("flipH") in ("true", "1") else (x, x + w)
                )
                top, bottom = (
                    (y + h, y) if xf.get("flipV") in ("true", "1") else (y, y + h)
                )
                arcs.append(
                    dict(
                        id=i,
                        drawing=[[left, top], [right, bottom]],
                        start=a.get("id"),
                        end=b.get("id"),
                        ports=[int(a.get("idx")), int(b.get("idx"))],
                    )
                )
        for e in arcs:
            e["points"] = [
                point(flow[e[k]], v) for k, v in zip(["start", "end"], e["ports"])
            ]
            assert all(math.dist(a, b) < 3 for a, b in zip(e["points"], e["drawing"]))
        assert (len(flow), len(arcs)) == ((7, 8) if doc.stem == "loop" else (4, 4))
        return [(nodes, edges), (flow, arcs)]


def verify(graph, items):
    rows = []
    for pos, (nodes, edges) in enumerate(graph):
        svg = items[pos][0] if len(items) > pos else None
        groups = svg.findall("g") if svg is not None else []
        assert not groups or len(groups) == len(nodes) + len(edges)

        def record(obj, kind, label, ok):
            rows.append(
                dict(
                    diagram=["org", "flow"][pos],
                    kind=kind,
                    id=obj["id"],
                    label=label,
                    depth=obj.get("depth", ""),
                    status="ok" if ok else "incorrect" if groups else "missing",
                )
            )

        def offset(g):
            return numbers(g.get("transform"))

        for node in nodes.values():
            match = [g for g in groups if content_svg(g) == node["text"]]
            ok = len(match) == 1 and match[0].find("rect") is not None
            if ok:
                g = match[0]
                r = g.find("rect")
                near(
                    offset(g) + [float(r.get(k)) for k in ("width", "height")],
                    [v / 12700 for v in node["box"]],
                )
                assert r.get("fill") != g.find("text").get("fill")
            record(node, node.get("role", "node"), node["text"], ok)
        used = set()
        for edge in edges:
            found = []
            for g in groups:
                line = g.find("line" if pos else "path")
                if line is None:
                    continue
                transform = offset(g)
                if g.get("transform", "").startswith("matrix("):
                    a, b, c, d, x, y = transform
                else:
                    x, y = transform
                    a, b, c, d = 1, 0, 0, 1
                if pos:
                    v = [float(line.get(k)) for k in ["x1", "y1", "x2", "y2"]]
                    ref = line.get("marker-end", "")
                    markers = [
                        m
                        for m in svg.iter("marker")
                        if ref == "url(#" + m.get("id") + ")"
                    ]
                    if (
                        len(markers) != 1
                        or markers[0].get("orient") != "auto"
                        or line.get("marker-start")
                    ):
                        continue
                    polygon = markers[0].find("polygon")
                    if polygon is None or numbers(polygon.get("points")) != [
                        10,
                        4,
                        0,
                        0,
                        0,
                        8,
                    ]:
                        continue
                else:
                    if (
                        re.search("[^ML0-9., +\\-]", line.get("d"))
                        or line.get("fill") != "none"
                    ):
                        continue
                    v = numbers(line.get("d"))
                points = [[x + a*u + c*t, y + b*u + d*t] for u, t in zip(v[::2], v[1::2])]
                if (
                    line.get("stroke") not in (None, "none")
                    and len(points) == len(edge["points"])
                    and all(
                        math.dist(p, [a / 12700, b / 12700]) < 0.02
                        for p, (a, b) in zip(points, edge["points"])
                    )
                ):
                    found.append(g)
            ok = len(found) == 1 and found[0] not in used
            if ok:
                used.add(found[0])
            record(
                edge,
                "edge",
                nodes[edge["start"]]["text"] + "→" + nodes[edge["end"]]["text"],
                ok,
            )
    return rows


def content_svg(g):
    return "".join(g.itertext()).strip()


def clear_corner(book, entry, b):
    # Only untransformed, uncropped images with a known intrinsic alpha channel.
    n = entry[0]
    assert (
        n.tag == "img"
        and b["style"] == "none"
        and "shape-outside:polygon" in n.get("style", "")
    )
    with ZipFile(book) as z:
        (file,) = [k for k in z.namelist() if k.endswith("/" + Path(n.get("src")).name)]
        im = Image.open(BytesIO(z.read(file))).convert("RGBA").getchannel("A")
    x, y, w, h = b["box"]
    for l, t, u, v in b["prose"]:
        if overlap(b["box"], [l, t, u, v]):
            bounds = (
                math.floor((l - x) * im.width / w),
                math.floor((t - y) * im.height / h),
                math.ceil((l + u - x) * im.width / w),
                math.ceil((t + v - y) * im.height / h),
            )
            if im.crop(bounds).getbbox():
                return False
    return True


def mutations(graph, items):
    for case in ("path", "direction", "label", "port", "parent", "missing"):
        pair = deepcopy(items)
        if case == "path":
            pair[0][0].find("g/path").set("d", "M 0 0 L 0 0")
        if case == "direction":
            pair[1][0].find("g/line").attrib.pop("marker-end")
        if case == "label":
            pair[0][0].find("g/text").text = "错误"
        if case == "port":
            pair[1][0].find("g/line").set("x1", "-100")
        if case == "parent":
            a, b = pair[0][0].findall("g/text")[:2]
            a.text, b.text = b.text, a.text
        if case == "missing":
            pair.pop()
        try:
            rows = verify(graph, pair)
        except AssertionError:
            continue
        assert any(v["status"] != "ok" for v in rows), case


def run(books, out, baseline):
    loop = (books / "loop-js.epub").exists()
    doc_graph = HERE / "loop.docx" if loop else DOC
    graph = model(doc_graph)
    (out / "source.json").write_text(
        json.dumps(graph, ensure_ascii=False, indent=2) + "\n"
    )
    summary = json.loads((books / "summary.json").read_text())
    (out / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n"
    )
    rows = []
    measure = []
    for name, doc in [("loop", doc_graph)] if loop else [("graph", DOC), ("C08", C08)]:
        views = json.loads((out / name / "boxes.json").read_text())
        assert (
            len(views) == 24
            and len({(v["engine"], v["width"], v["zoom"]) for v in views}) == 24
        )
        for engine in ["js", "go"]:
            book = books / (doc.stem + "-" + engine + ".epub")
            check = next(
                i
                for i in summary["results"]
                if i["engine"] == engine and i["sample"] == doc.stem
            )
            assert check["exit"] == 0 and not check["counts"]
            for file, key in [(doc, "inputSha256"), (book, "epubSha256")]:
                assert sha256(file.read_bytes()).hexdigest() == check[key]
            items = output(book)
            if name != "C08":
                assert len(items) == 2 or (baseline and len(items) == 1)
                rows.extend(dict(engine=engine, **r) for r in verify(graph, items))
                if not baseline:
                    mutations(graph, items)
                objects = [{"kind": "svg"}] * 2
                indices = [0, 1]
            else:
                objects = source(doc)
                indices = [r["dom"] for r in compare(objects, items)]
            for view in views:
                if view["engine"] != engine:
                    continue
                boxes = view["b"]
                assert len(boxes) == len(items)
                for i, (s, k) in enumerate(zip(objects, indices), 1):
                    flags = []
                    note = ""
                    if k >= len(boxes):
                        flags.append("missing")
                    else:
                        b = boxes[k]
                        issues = visual(s, b, boxes, k, view["width"])
                        if issues != "ok":
                            flags = issues.split("|")
                        if (
                            name == "C08"
                            and "prose" in flags
                            and s["kind"] == "pic"
                            and clear_corner(book, items[k], b)
                        ):
                            flags.remove("prose")
                            note = "transparent-pixels"
                        if any(
                            overlap(b["actual"], boxes[j]["actual"])
                            for j in indices
                            if j != k and j < len(boxes)
                        ):
                            flags.append("objects")
                        lines = b["textLines"]
                        for j, line in enumerate(lines):
                            if not inside(line, b["box"]):
                                flags.append("line-bounds")
                            if any(overlap(line, prev) for prev in lines[:j]):
                                flags.append("line-overlap")
                        if name != "C08":
                            assert len(b["labels"]) == len(graph[k][0])
                            for label, rect, frame in b["labels"]:
                                if not inside(rect, frame):
                                    flags.append(label)
                    measure.append(
                        dict(
                            sample=name,
                            engine=engine,
                            width=view["width"],
                            zoom=view["zoom"],
                            object=i,
                            status="|".join(flags) or "ok",
                            note=note,
                        )
                    )
    for key, data in [("relations", rows), ("zoom", measure)]:
        csvfile(out / (key + ".csv"), data)
        bad = [r for r in data if r["status"] != "ok"]
        print(
            key,
            len(data),
            len(bad),
            "transparent",
            sum(bool(r.get("note")) for r in data),
        )
        if not baseline:
            assert not bad, bad[:2]


if __name__ == "__main__":
    run(Path(sys.argv[1]), Path(sys.argv[2]), "--baseline" in sys.argv)
