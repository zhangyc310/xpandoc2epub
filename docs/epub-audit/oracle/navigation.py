"""Focused oracle for C10 and Nav. Paragraph offsets include table cells."""
import json, re, sys
from pathlib import Path
from zipfile import ZipFile
from urllib.parse import urljoin, unquote, urldefrag, quote
from xml.etree import ElementTree as E

from sample import W, R

out = Path(sys.argv[1]).resolve()
spine = {}
jobs = {}
negative = []


def norm(s):
    return re.sub(r"\s+", "", s)


def source(src):
    with ZipFile(src) as z:
        ps = E.fromstring(z.read("word/document.xml")).findall(".//{*}p")
        rel = {
            e.get("Id"): e.get("Target")
            for e in E.fromstring(z.read("word/_rels/document.xml.rels"))
        }

    def txt(p, tag="t"):
        return "".join(x.text or "" for x in p.findall(".//{*}" + tag))

    def attr(e, k):
        return e.get("{" + W + "}" + k)

    marks = {
        attr(b, "name"): i
        for i, p in enumerate(ps)
        for b in p.findall(".//{*}bookmarkStart")
    }
    refs = []
    heads = []
    xe = []
    for i, p in enumerate(ps):
        instr = txt(p, "instrText").strip()
        if "XE " in instr:
            xe.append((i, instr[instr.index("XE ") :]))
        for b in p.findall(".//{*}hyperlink"):
            target = attr(b, "anchor") or rel[b.get("{" + R + "}id")]
            refs.append(
                (
                    i,
                    instr or "hyperlink",
                    target,
                    re.sub(r"[0-9]+$", "", txt(b)) if "PAGEREF" in instr else txt(b),
                )
            )
        if not p.findall(".//{*}hyperlink"):
            values = []
            cache = None
            for node in p.iter():
                if node.tag.endswith("}fldChar"):
                    if attr(node, "fldCharType") == "separate":
                        cache = ""
                    elif attr(node, "fldCharType") == "end" and cache is not None:
                        values.append(cache)
                        cache = None
                if node.tag.endswith("}t") and cache is not None:
                    cache += node.text or ""
            for m in re.finditer(r"\b(PAGEREF|REF)\s+(\S+)", instr):
                refs.append((i, m[1], m[2], values.pop(0)))
        style = p.find("./{*}pPr/{*}pStyle")
        if style is not None:
            v = attr(style, "val")
            if re.fullmatch("(Heading)?[123]", v):
                heads.append((i, int(v[-1])))
    # Resolve each cached index term against XE occurrences in document order.
    if xe:
        for pos in range(129, 136):
            term = re.sub(r"[0-9, ]+$", "", txt(ps[pos]))
            matches = [
                (k, i, desc)
                for k, (i, desc) in enumerate(xe, 1)
                if desc.split('"')[1].split(":")[-1] == term
            ]
            assert term and matches
            for ordinal, (k, i, desc) in enumerate(matches, 1):
                marks[desc + str(k)] = i
                refs.append((pos, "INDEX", desc + str(k), f"[{ordinal}]"))

    def context(i):
        return txt(ps[i])

    result = []
    for i, kind, name, label in refs:
        j = marks.get(name)
        result.append(
            dict(
                p=i,
                kind=kind,
                name=name,
                label=label,
                source=context(i),
                target=j,
                expected=context(j) if j is not None else name,
            )
        )
    for i, depth in heads:
        result.append(
            dict(
                p=i,
                kind="nav",
                depth=depth,
                name=context(i),
                label=context(i),
                target=i,
                expected=context(i) + (context(i + 1) if context(i) == "同名章" else ""),
                source=context(i),
            )
        )
    return result


def inspect(folder, file, href, ref):
    if href.startswith(("http:", "https:")):
        return ("external" if href == ref["expected"] else "wrong", href)
    path, frag = urldefrag(urljoin(file, href))
    root = E.parse(folder / unquote(path))
    hits = [e for e in root.iter() if e.get("id") == unquote(frag)]
    if len(hits) != 1:
        return ("duplicate" if hits else "missing", "")
    parents = {c: p for p in root.iter() for c in p}
    e = hits[0]
    if e.tag.endswith("}section"):
        e = next(iter(e))
    while e in parents and e.tag.split("}")[-1] not in ("p", "h1", "h2", "h3", "h4"):
        e = parents[e]
    text = "".join(e.itertext())
    if ref["name"] == "同名章":
        text += "".join(list(parents[e])[list(parents[e]).index(e) + 1].itertext())
    return ("ok" if norm(ref["expected"]) in norm(text) else "wrong", text)


def book(src, engine):
    key = src.stem + "-" + engine
    folder = out / key
    with ZipFile(out / (key + ".epub")) as z:
        z.extractall(folder)
    opf = (
        E.parse(folder / "META-INF/container.xml")
        .find(".//{*}rootfile")
        .get("full-path")
    )
    pkg = E.parse(folder / opf)
    items = {
        i.get("id"): urljoin(opf, i.get("href")) for i in pkg.findall(".//{*}item")
    }
    nav = next(
        items[i.get("id")]
        for i in pkg.findall(".//{*}item")
        if "nav" in i.get("properties", "").split()
    )
    files = [items[i.get("idref")] for i in pkg.findall(".//{*}itemref")]
    chapters = [Path(f).stem for f in files if Path(f).stem.startswith("ch")]
    assert chapters == (
        ["ch001", "ch002"] if src.stem == "Nav" else ["ch001", "ch002", "ch003"]
    )
    if src.stem == "Nav":
        paragraphs = [
            norm("".join(p.itertext()))
            for f in files
            for p in E.parse(folder / f).findall(".//{*}p")
        ]
        for start, end in [
            ("甲章开端", "甲章末段"),
            ("E=mc²（式7）", "公式说明"),
            ("图8月相", "插图说明"),
            ("表9周期", "表格说明"),
        ]:
            assert (start, end) in list(zip(paragraphs, paragraphs[1:]))
    spine[key] = [str(folder / f) for f in files]
    refs = source(src)
    links = []
    for f in dict.fromkeys(files + [nav]):
        root = E.parse(folder / f)
        ids = [e.get("id") for e in root.iter() if e.get("id")]
        assert len(ids) == len(set(ids))
        parents = {c: p for p in root.iter() for c in p}
        for idx, a in enumerate(root.findall(".//{*}a[@href]")):
            href = a.get("href")
            depth = 0
            if f == nav:
                e = a
                while e in parents:
                    e = parents[e]
                    if e.tag.endswith("}ol"):
                        depth += 1
                if href.endswith("#域与引用探针"):
                    continue
                if "#" not in href or "title_page" in href:
                    continue
            if "#docx-xe-" in href:
                block = a
                while not block.tag.endswith("}p"):
                    block = parents[block]
                term = "".join(block.itertext()).split("[")[0].strip()
                assert term == re.sub(r"[0-9, ]+$", "", refs[len(links)]["source"])
            links.append((f, idx, href, "".join(a.itertext()), depth))
    if len(links) != len(refs):
        print(
            key,
            len(links),
            len(refs),
            links[-7:],
            [(r["p"], r.get("depth")) for r in refs if r["kind"] == "nav"],
        )
        raise ValueError("unexpected link count")
    jobs[key] = []
    for ref, (f, idx, href, label, depth) in zip(refs, links):
        state, text = inspect(folder, f, href, ref)
        if depth != ref.get("depth", 0) or norm(ref["label"]) not in norm(label):
            state = "label/depth"
        if state not in ("ok", "external"):
            print(key, ref["p"], state, href, label, depth, ref["label"], text[:50])
        jobs[key].append(
            dict(
                **ref,
                file=f,
                idx=idx,
                href=href,
                actual=text,
                display=label,
                state=state,
            )
        )
    if src.stem == "Nav":
        first = jobs[key][0]
        path, frag = urldefrag(first["href"])
        dest = folder / urljoin(first["file"], path)
        original = dest.read_bytes()
        origin = folder / first["file"]
        saved = origin.read_bytes()
        for mode, h in [
            ("wrong", jobs[key][1]["href"]),
            ("missing", path + "#absent"),
            ("duplicate", first["href"]),
            ("ok", path + "#" + quote(frag)),
        ]:
            try:
                if mode == "duplicate":
                    dest.write_bytes(
                        original.replace(
                            b"</body>", f'<span id="{frag}"/></body>'.encode()
                        )
                    )
                origin.write_bytes(saved.replace(first["href"].encode(), h.encode(), 1))
                uri = E.parse(origin).find(".//{*}a[@href]").get("href")
                assert uri == h
                observed, _ = inspect(folder, first["file"], uri, first)
                negative.append([key, mode, h, observed])
                assert mode == observed
            finally:
                dest.write_bytes(original)
                origin.write_bytes(saved)


for arg in sys.argv[2:]:
    for engine in ("js", "go"):
        book(Path(arg), engine)
for name, data in [("spine", spine), ("jobs", jobs), ("negative", negative)]:
    (out / (name + ".json")).write_text(json.dumps(data, ensure_ascii=False, indent=2))
