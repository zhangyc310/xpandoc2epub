"""Run only on the local QA corpus. Read raw OPC and EPUB packages independently."""
import json, sys, re, hashlib
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
from urllib.parse import urljoin, unquote
from chart_test import charts
import math_audit, relation_audit, locate, drawing_audit
from collections import Counter


def dump(p, d):
    p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n")


def sha(b):
    return hashlib.sha256(b).hexdigest()


def name(e):
    return E.QName(e).localname


def first(e, k):
    return next(e.iter("{*}" + k), None)


def attr(e, k):
    return next((v for a, v in e.attrib.items() if E.QName(a).localname == k), None)


def word(path):
    z = ZipFile(path)
    objects = []
    for part in ["word/document.xml", "word/footnotes.xml", "word/endnotes.xml"]:
        if part not in z.namelist():
            continue
        root = E.fromstring(z.read(part))
        rel = urljoin(part, "_rels/" + Path(part).name + ".rels")
        links = (
            {
                e.get("Id"): e.get("Target")
                if e.get("TargetMode") == "External"
                else urljoin(part, e.get("Target"))
                for e in E.fromstring(z.read(rel))
            }
            if rel in z.namelist()
            else {}
        )
        for e in root.iter():
            if name(e) not in ["drawing", "object", "pict", "oMath"]:
                continue
            parents = list(e.iterancestors())
            p = next((x for x in parents if name(x) == "p"), e)
            run = next((x for x in parents if name(x) == "r"), None)
            hidden = run.find("{*}rPr/{*}vanish") if run is not None else None
            deleted = any(name(x) in ("del", "moveFrom") for x in parents)
            props = [
                dict(node=name(x), **x.attrib)
                for x in e.iter()
                if name(x) in ("docPr", "cNvPr", "shape", "imagedata", "OLEObject")
            ]
            refs = []
            for x in e.iter():
                for k, v in x.attrib.items():
                    if "relationships}" in k and v in links:
                        target = links[v]
                        refs.append(
                            dict(
                                node=name(x),
                                id=v,
                                target=target,
                                sha=sha(z.read(target))
                                if target in z.namelist()
                                else None,
                            )
                        )
            for ref in refs:
                if ref["node"] == "svgBlip" and ref["sha"]:
                    svg = E.fromstring(z.read(ref["target"]))
                    ref["svg"] = dict(
                        attributes=dict(svg.attrib),
                        title=svg.findtext("{*}title", ""),
                        desc=svg.findtext("{*}desc", ""),
                    )
            dec = e.find(
                ".//{*}docPr//{http://schemas.microsoft.com/office/drawing/2017/decorative}decorative"
            )
            deco = dec is not None and dec.get("val") in ("1", "true", "on")
            label = lambda k: next(
                (x[k].strip() for x in props if x.get(k, "").strip()), ""
            )
            desc = label("descr") or label("alt")
            title = label("title")
            text = "".join(x.text or "" for x in p.iter("{*}t"))
            nxt = p.getnext()
            objects.append(
                dict(
                    branch=next(
                        (name(x) for x in parents if name(x) in ("Choice", "Fallback")),
                        "direct",
                    ),
                    part=part,
                    path=root.getroottree().getpath(e),
                    kind=name(e),
                    ancestors=[name(x) for x in parents],
                    context=text,
                    next="".join(x.text or "" for x in nxt.iter("{*}t"))[:100]
                    if nxt is not None
                    else "",
                    hidden=hidden is not None
                    and attr(hidden, "val") not in ("0", "off", "false"),
                    deleted=deleted,
                    props=props,
                    refs=refs,
                    decorative=deco,
                    description=desc,
                    title=title,
                    link=next(
                        (
                            links.get(attr(x, "id"))
                            for x in parents
                            if name(x) == "hyperlink"
                        ),
                        None,
                    ),
                )
            )
    result = dict(sha=sha(path.read_bytes()), objects=objects)
    if path.stem.startswith("C08"):
        result["drawings"] = drawing_audit.source(path)
    if path.stem in ("graph", "loop"):
        result["models"] = relation_audit.model(path)
    if path.stem.startswith("C09"):
        result["charts"] = list(charts.source(path))
    if path.stem.startswith("C13") or path.stem in [
        "structures",
        "fallbacks",
        "public-samples",
    ]:
        result["math"] = math_audit.source(path)
    return result


def package(path, folder):
    z = ZipFile(path)
    root = (
        E.fromstring(z.read("META-INF/container.xml"))
        .find(".//{*}rootfile")
        .get("full-path")
    )
    opf = E.fromstring(z.read(root))
    items = {
        e.get("id"): unquote(urljoin(root, e.get("href"))) for e in opf.iter("{*}item")
    }
    spine = [items[e.get("idref")] for e in opf.iter("{*}itemref")]
    for f in spine:
        assert f in z.namelist() and (folder / f).resolve().is_relative_to(
            folder.resolve()
        )
    for f in z.namelist():
        if f in items.values() or f == root:
            z.extract(f, folder)
    return dict(
        spine=spine,
        items=items,
        meta=[
            (e.get("property"), e.text)
            for e in opf.iter("{*}meta")
            if e.get("property")
        ],
        hashes={k: sha(z.read(k)) for k in items.values() if k in z.namelist()},
    )


if __name__ == "__main__":
    out = Path(sys.argv[1])
    books = {}
    sources = {}
    maths = []
    for path in map(Path, sys.argv[2:]):
        sources[path.stem] = src = word(path)
        files = [out / (path.stem + "-" + e + ".epub") for e in ["js", "go"]]
        for f in files:
            books[f.stem] = package(f, out / "unpacked" / f.stem)
        if "math" in src:
            try:
                maths.extend(math_audit.audit(path, files))
            except AssertionError as e:
                maths.append(dict(book=path.stem, verdict="count mismatch " + str(e)))
    dump(out / "source.json", sources)
    dump(out / "math.json", maths)
    dump(out / "packages.json", books)
    dump(out / "spine.json", {k: v["spine"] for k, v in books.items()})
