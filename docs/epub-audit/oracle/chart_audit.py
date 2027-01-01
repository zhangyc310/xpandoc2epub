"""C09 independent chart XML, embedded worksheet and SVG geometry audit."""
import csv, io, json, math, re, sys
from pathlib import Path
from zipfile import ZipFile
from hashlib import sha256
from urllib.parse import urljoin
from xml.etree import ElementTree as ET
from integrity import publication

RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def xml(z, k):
    e = ET.fromstring(z.read(k))
    for t in e.iter():
        t.tag = t.tag.split("}")[-1]
    return e


def target(z, part, node):
    rel = urljoin(part, "_rels/" + part.split("/")[-1] + ".rels")
    link = next(n for n in xml(z, rel) if n.get("Id") == node.get(RID))
    assert link.get("TargetMode") != "External"
    return urljoin(part, link.get("Target"))


def worksheet(data):
    with ZipFile(io.BytesIO(data)) as z:
        book = "xl/workbook.xml"
        sheets = {}
        strings = (
            ["".join(n.itertext()) for n in xml(z, "xl/sharedStrings.xml")]
            if "xl/sharedStrings.xml" in z.namelist()
            else []
        )
        for sheet in xml(z, book).find("sheets"):
            cells = {}
            for cell in xml(z, target(z, book, sheet)).findall("sheetData/row/c"):
                v = cell.findtext("v")
                if cell.get("t") == "s":
                    v = strings[int(v)]
                if cell.get("t") == "inlineStr":
                    v = "".join(cell.find("is").itertext())
                cells[cell.get("r")] = v
            sheets[sheet.get("name")] = cells
        return sheets


def reference(node, sheets, ledger):
    formula = node.findtext("f")
    sheet, span = formula.rsplit("!", 1)
    col, start, col2, end = re.fullmatch(
        r"([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?", span.replace("$", "")
    ).groups()
    assert col2 in (None, col)
    cache = next(e for e in node if e.tag.endswith("Cache"))
    points = cache.findall("pt")
    count = int(cache.find("ptCount").get("val"))
    assert len(points) == count == int(end or start) - int(start) + 1
    assert sorted(int(t.get("idx")) for t in points) == list(range(count))
    result = []
    for i, pt in enumerate(sorted(points, key=lambda p: int(p.get("idx")))):
        addr = col + str(int(start) + i)
        actual = sheets[sheet.strip("'")][addr]
        raw = pt.findtext("v")
        assert (
            math.isclose(float(raw), float(actual), abs_tol=1e-12, rel_tol=1e-12)
            if node.tag == "numRef"
            else actual == raw
        ), (formula, addr, raw, actual)
        ledger.append(dict(formula=formula, cell=addr, cache=raw, excel=actual))
        result.append(raw)
    return result


def val(node, key, default=""):
    item = node.find(key)
    return default if item is None else item.get("val")


def title(node):
    return "".join(n.text or "" for n in node.findall("title//t"))


def color(node):
    return "#" + val(node, "spPr//srgbClr", val(node, "marker//srgbClr"))


def source(doc):
    with ZipFile(doc) as z:
        part = "word/document.xml"
        paras = xml(z, part).findall("body/p")
        for i, para in enumerate(paras):
            drawing = para.find(".//graphicData/chart")
            if drawing is None:
                continue
            caption = "".join(t.text or "" for t in paras[i - 1].findall(".//t"))
            file = target(z, part, drawing)
            root = xml(z, file)
            name = target(z, file, root.find("externalData"))
            data = z.read(name)
            sheets = worksheet(data)
            chart = root.find("chart")
            area = chart.find("plotArea")
            axes = {
                val(ax, "axId"): dict(
                    kind=ax.tag,
                    side=val(ax, "axPos"),
                    hidden=val(ax, "delete") == "1",
                    title=title(ax),
                    fmt=ax.find("numFmt").get("formatCode"),
                    cross=val(ax, "crossAx"),
                    direction=val(ax, "scaling/orientation"),
                )
                for ax in area
                if ax.tag in ("catAx", "valAx")
            }
            series = []
            for plot in area:
                if not plot.tag.endswith("Chart"):
                    continue
                ids = [t.get("val") for t in plot.findall("axId")]
                for ser in plot.findall("ser"):
                    ledger = []

                    def values(k):
                        return reference(ser.find(k)[0], sheets, ledger)

                    label = values("tx")[0]
                    xy = plot.tag == "scatterChart"
                    xs = values("xVal" if xy else "cat")
                    ys = values("yVal" if xy else "val")
                    assert len(xs) == len(ys)
                    dl = {
                        t.tag: t.get("val", t.text)
                        for d in [plot.find("dLbls"), ser.find("dLbls")]
                        if d is not None
                        for t in d
                    }
                    series.append(
                        dict(
                            label=label,
                            kind=plot.tag,
                            order=int(val(ser, "order")),
                            axes=ids,
                            x=xs,
                            y=ys,
                            color=color(ser),
                            colors={
                                int(val(t, "idx")): color(t) for t in ser.findall("dPt")
                            },
                            marker=val(ser, "marker/symbol", "none"),
                            smooth=val(ser, "smooth") == "1",
                            dash=val(ser, "spPr/ln/prstDash"),
                            line=ser.find("spPr/ln/noFill") is None,
                            group=val(plot, "grouping"),
                            horizontal=val(plot, "barDir") == "bar",
                            hole=float(val(plot, "holeSize", "0")) / 100,
                            angle=float(val(plot, "firstSliceAng", "0")),
                            labels=dl,
                            cells=ledger,
                        )
                    )
            yield dict(
                paragraph=i + 1,
                caption=caption,
                xml=file,
                xlsx=name,
                sha256=sha256(data).hexdigest(),
                title=title(chart),
                legend=val(chart, "legend/legendPos"),
                axes=axes,
                series=series,
            )


def svgs(path):
    pages, parts, _ = publication(path)
    for file, _ in pages:
        for e in ET.fromstring(parts[file][0]).findall(".//{*}svg"):
            if "docx-chart-svg" not in e.get("class", "").split():
                continue
            for t in e.iter():
                t.tag = t.tag.split("}")[-1]
            yield e


def text(e):
    return "".join(e.itertext()).strip()


def num(e, k):
    return float(e.get(k))


def close(a, b, tol=0.015):
    assert abs(a - b) <= tol, (a, b)


def numbers(s):
    return list(map(float, re.findall(r"-?\d+(?:\.\d+)?", s)))


def marker(e):
    if e.tag == "circle":
        return num(e, "cx"), num(e, "cy")
    if e.tag == "rect":
        return num(e, "x") + num(e, "width") / 2, num(e, "y") + num(e, "height") / 2
    a = numbers(e.get("points"))
    return sum(a[::2]) / 4, sum(a[1::2]) / 4


def scale(ticks, coord, percent):
    assert len(ticks) >= 2
    pts = []
    for t in ticks:
        assert text(t).endswith("%") == percent
        pts.append(
            (float(text(t).rstrip("%")) / (100 if percent else 1), num(t, coord))
        )
    pts.sort()
    (a, x), (b, y) = pts[0], pts[-1]
    slope = (y - x) / (b - a)
    assert (slope > 0) == (coord == "x")
    for i, (v, p) in enumerate(pts):
        close(x + slope * (v - a), p)
        close(v, a + i * (b - a) / (len(pts) - 1), 1e-9)
    return lambda p: a + (p - x) / slope


def compare(src, svg):
    labels = svg.findall("text")
    assert [s["order"] for s in src["series"]] == list(range(len(src["series"])))
    expected_paths = sum(
        len(s["y"])
        if s["colors"]
        else int(s["kind"] in ("lineChart", "scatterChart") and s["line"])
        for s in src["series"]
    )
    assert len(svg.findall("path")) == expected_paths
    assert text(labels[0]) == src["title"]
    series = src["series"]
    circular = bool(series[0]["colors"])
    legend = series[0]["x"] if circular else [s["label"] for s in series]
    key = labels[-len(legend) :]
    assert list(map(text, key)) == legend
    shapes = list(svg)
    first = shapes.index(key[0])
    while shapes[first - 1].tag != "text":
        first -= 1
    marks = shapes[1:first]
    for j, t in enumerate(key):
        i = shapes.index(t)
        swatch = shapes[i - 1]
        expected = series[0]["colors"][j] if circular else series[j]["color"]
        assert swatch.get("stroke" if swatch.tag == "line" else "fill") == expected, (
            swatch.attrib,
            expected,
        )
        if src["legend"] == "b":
            assert num(t, "y") > float(svg.get("viewBox").split()[3]) * 0.88
        else:
            assert (
                src["legend"] == "r"
                and num(t, "x") > float(svg.get("viewBox").split()[2]) * 0.8
            )
    content = labels[1 : -len(key)]
    axes = src["axes"]
    scales = {}
    for aid, axis in axes.items():
        assert axis["direction"] == "minMax" and axes[axis["cross"]]["cross"] == aid
        if axis["hidden"]:
            continue
        side = axis["side"]
        if axis["title"]:
            assert any(text(t) == axis["title"] and t.get("transform") for t in content)
        if axis["kind"] == "valAx":
            ticks = [
                t
                for t in content
                if t.get("text-anchor")
                == {"b": "middle", "l": "end", "r": "start"}[side]
                and not t.get("transform")
            ]
            scales[aid] = scale(ticks, "x" if side == "b" else "y", axis["fmt"] == "0%")
    if not circular:
        expected = [
            t
            for t in content
            if not t.get("transform") and not re.fullmatch(r"[0-9.]+%?", text(t))
        ]
        assert list(map(text, expected)) == (
            [] if series[0]["kind"] == "scatterChart" else series[0]["x"]
        )
    result = []
    totals = {}
    for j, s in enumerate(series):
        n = len(s["y"])
        col = s["color"]

        def emit(i, x, y):
            close(y, float(s["y"][i]), 0.003 if circular else abs(inv(0.002) - inv(0)))
            if s["kind"] == "scatterChart":
                close(x, float(s["x"][i]), 0.001)
            else:
                assert x == s["x"][i]
            result.append(
                dict(
                    series=s["label"],
                    slot=i + 1,
                    category=s["x"][i],
                    value=s["y"][i],
                    svgX=x,
                    svgValue=round(y, 5),
                )
            )

        if circular:
            paths = svg.findall("path")
            assert len(paths) == n == len(content)
            assert s["labels"]["showCatName"] == s["labels"]["showPercent"] == "1"
            total = sum(map(float, s["y"]))
            angle = math.radians(s["angle"] - 90)
            for i, p in enumerate(paths):
                assert p.get("fill") == s["colors"][i]
                start, arc, *rest = p.get("d").split(" A ")
                x, y = numbers(start)[-2:]
                r, ry, rot, large, cw, u, v = numbers(arc)[:7]
                assert r == ry and cw == 1 and rot == 0
                if i == 0:
                    cx, cy = x - r * math.cos(angle), y - r * math.sin(angle)
                close(x, cx + r * math.cos(angle))
                close(y, cy + r * math.sin(angle))
                close(math.hypot(u - cx, v - cy), r)
                delta = (math.atan2(v - cy, u - cx) - angle) % math.tau
                assert large == int(delta > math.pi)
                angle += delta
                close(numbers(rest[0])[0] / r if rest else 0, s["hole"], 0.001)
                assert text(content[i]) == s["x"][i] + s["labels"][
                    "separator"
                ] + format(float(s["y"][i]) / total, ".0%")
                emit(i, s["x"][i], total * delta / math.tau)
            continue
        assert not any(
            s["labels"].get(k) == "1" for k in ("showVal", "showPercent", "showCatName")
        )
        xa, ya = s["axes"]
        inv = scales[ya]
        horiz = s["horizontal"]
        cat = (
            []
            if s["kind"] == "scatterChart"
            else [t for t in content if text(t) in s["x"]]
        )
        coord = "y" if horiz else "x"
        if cat:
            assert list(map(text, cat)) == s["x"]
            assert (num(cat[0], coord) > num(cat[-1], coord)) == horiz
        if s["kind"] == "barChart":
            bars = [m for m in marks if m.tag == "rect" and m.get("fill") == col]
            assert len(bars) == n == len(cat)
            for i, b in enumerate(bars):
                center = marker(b)[int(horiz)]
                if (
                    s["group"] == "stacked"
                    or len([z for z in series if z["kind"] == "barChart"]) == 1
                ):
                    close(center, num(cat[i], coord))
                else:
                    peers = [
                        m
                        for m in marks
                        if m.tag == "rect"
                        and m.get("fill") in [z["color"] for z in series]
                    ]
                    xs = [marker(m)[0] for m in peers[i::n]]
                    assert xs == sorted(xs)
                    close(sum(xs) / len(xs), num(cat[i], coord))
                start = num(b, "x") if horiz else num(b, "y") + num(b, "height")
                end = start + num(b, "width") if horiz else num(b, "y")
                close(inv(start), totals.get(i, 0))
                if s["group"] == "stacked":
                    totals[i] = totals.get(i, 0) + float(s["y"][i])
                emit(i, text(cat[i]), inv(end) - inv(start))
            continue
        paths = [m for m in marks if m.tag == "path" and m.get("stroke") == col]
        assert len(paths) == int(s["line"])
        coords = []
        if paths:
            p = paths[0]
            assert bool(p.get("stroke-dasharray")) == bool(s["dash"])
            assert (" C " in p.get("d")) == s["smooth"]
            coords = [numbers(part)[-2:] for part in re.split(" [LC] ", p.get("d"))]
            assert len(coords) == n
        symbols = [
            m
            for m in marks
            if m.tag in ("circle", "rect", "polygon") and m.get("stroke") == col
        ]
        assert len(symbols) == (0 if s["marker"] == "none" else n)
        for i in range(n):
            if symbols:
                assert (
                    symbols[i].tag
                    == {"circle": "circle", "square": "rect", "diamond": "polygon"}[
                        s["marker"]
                    ]
                )
                x, y = marker(symbols[i])
                if paths:
                    close(x, coords[i][0])
                    close(y, coords[i][1])
            else:
                x, y = coords[i]
            if cat:
                close(x, num(cat[i], "x"))
            emit(i, text(cat[i]) if cat else round(scales[xa](x), 5), inv(y))
    return result


def csvfile(path, rows):
    with path.open("w") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def report(folder, out, baseline=False):
    from integrity import clean

    doc = next(Path("probe").glob("C09-*.docx"))
    src = list(source(doc))
    assert len(src) == 7
    summary = json.loads((folder / "summary.json").read_text())
    assert summary["wasm"] == sha256(Path("dist/pandoc.wasm").read_bytes()).hexdigest()
    assert len(summary["results"]) == 2
    for item in summary["results"]:
        assert item["exit"] == 0 and not item["counts"]
        assert sha256(doc.read_bytes()).hexdigest() == item["inputSha256"]
        assert (
            sha256(
                (folder / (doc.stem + "-" + item["engine"] + ".epub")).read_bytes()
            ).hexdigest()
            == item["epubSha256"]
        )
    with (Path(__file__).resolve().parents[1] / "math/mtef/current.csv").open() as f:
        old = [r for r in csv.DictReader(f) if r["class"] == "chart"]
    assert len(old) == 14
    boxes = json.loads((out / "boxes.json").read_text())
    assert len(boxes) == 42
    (out / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n"
    )
    (out / "source.json").write_text(
        json.dumps(src, ensure_ascii=False, indent=2) + "\n"
    )
    cells = [
        dict(chart=i, series=s["label"], **cell)
        for i, c in enumerate(src, 1)
        for s in c["series"]
        for cell in s["cells"]
    ]
    csvfile(out / "excel.csv", cells)
    charts = []
    points = []
    for engine in ("js", "go"):
        path = folder / (doc.stem + "-" + engine + ".epub")
        items = list(svgs(path))
        stream = clean("".join(t for _, t in publication(path)[0]))
        assert len(items) == len(src)
        for i, (c, svg) in enumerate(zip(src, items), 1):
            segment = next(
                r
                for r in old
                if r["book"] == path.stem and r["output"].startswith(clean(c["title"]))
            )
            body = clean("".join(text(n) for n in svg.findall("text")))
            assert body == segment["output"] and clean(c["caption"]) + body in stream, (
                engine,
                i,
            )
            rows = compare(c, svg)
            points.extend(
                dict(engine=engine, id=segment["id"], chart=i, **r) for r in rows
            )
            views = [r for r in boxes if r["engine"] == engine and r["id"] == i]
            assert sorted(r["width"] for r in views) == [320, 390, 768]
            for view in views:
                assert clean("".join(t["s"] for t in view["text"])) == body
            charts.append(
                dict(
                    engine=engine,
                    id=segment["id"],
                    chart=i,
                    wordParagraph=c["paragraph"],
                    title=c["title"],
                    kind="+".join(dict.fromkeys(s["kind"] for s in c["series"])),
                    series=len(c["series"]),
                    points=len(rows),
                    legend=c["legend"],
                    axes=len(c["axes"]),
                    caption=c["caption"],
                    visual=" / ".join(
                        str(v["width"]) + " " + ",".join(v["errors"])
                        for v in views
                        if v["errors"]
                    )
                    or "ok",
                )
            )
    csvfile(out / "points.csv", points)
    csvfile(out / "segments.csv", charts)
    bad = [r for r in boxes if r["errors"]]
    print(
        len(cells),
        "worksheet references",
        len(points),
        "SVG points",
        len(charts),
        "segments",
        len(bad),
        "flagged views",
    )
    assert len(cells) == 158 and len(points) == 144
    if not baseline:
        assert not bad


if __name__ == "__main__":
    report(Path(sys.argv[1]), Path(sys.argv[2]), "--baseline" in sys.argv)
