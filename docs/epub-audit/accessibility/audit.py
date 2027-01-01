from extract import *
from rules import *
from graph_test import relations


def read(p):
    return json.loads(p.read_text())


def audit(out):
    sources = read(out / "source.json")
    books = read(out / "packages.json")
    totals = Counter()
    ace = []
    records = {}
    rules = Counter()
    for book, info in books.items():
        key, engine = book.rsplit("-", 1)
        src = sources[key]
        pages = read(out / (book + ".ax.json"))["data"]
        report = read(out / (book + ".ace") / "report.json")
        for doc in report["assertions"]:
            for x in doc["assertions"]:
                test = x["earl:test"]
                rule = test["dct:title"]
                rules[rule] += 1
                result = x["earl:result"]
                ace.append(
                    dict(
                        book=book,
                        file=doc["earl:testSubject"]["url"],
                        rule=rule,
                        impact=test["earl:impact"],
                        element=result.get("html"),
                        pointer=result.get("earl:pointer"),
                        reason=result.get("dct:description"),
                        source=key,
                        area="OPF"
                        if rule.startswith("metadata")
                        else "notes"
                        if rule.startswith("epub-type")
                        else "formula"
                        if rule
                        in [
                            "role-img-alt",
                            "svg-img-alt",
                            "scrollable-region-focusable",
                        ]
                        else "visual-review",
                    )
                )
        issues = []
        pairs = []
        counts = Counter()
        pictures = []
        graphs = []
        links = []
        keyboard = []
        for page in pages:
            f = page["file"]
            root = E.parse(str(out / "unpacked" / book / f)).getroot()
            errors = refs(root) + private(root, src["objects"])
            issues.extend([f, x] for x in errors)
            keyboard += page["keyboard"]
            counts["views"] += len(page["views"])
            for v in page["views"]:
                counts.update("view:" + x[0] for x in v["issues"])
            for tag in ["img", "svg", "math", "a"]:
                xml = list(root.iter("{*}" + tag))
                if tag == "a":
                    xml = [e for e in xml if e.get("href")]
                objs = [o for o in page["objects"] if o["tag"] == tag]
                assert len(xml) == len(objs), (book, tag, len(xml), len(objs))
                for e, o in zip(xml, objs):
                    counts[tag] += 1
                    ax = o["ax"] or {}
                    counts["AX:" + str(ax.get("role"))] += 1
                    if tag == "img":
                        pictures.append((f, e, o))
                    if tag == "a":
                        links.append(o)
                        if not clean(ax.get("name")):
                            issues.append([f, "link-no-name", o["attrs"].get("href")])
                    if tag == "svg":
                        graphs.append((f, e, o))
                    if tag == "math":
                        err = formula(e)
                        if ax.get("role") not in ["MathMLMath", "math"] or ax.get(
                            "ignored"
                        ):
                            err.append("math-AX")
                        if err:
                            issues.append([f, err])
        if key in ["word", "boundary"]:
            remaining = list(pictures)
            for s in src["objects"]:
                anchor = s["context"][:4]
                found = [t for t in pictures if t[2]["text"].startswith(anchor)]
                errors = []
                row = dict(
                    anchor=anchor,
                    source=s["path"],
                    id=s["props"][0]["id"],
                    expected=s["description"] or s["title"],
                    errors=errors,
                )
                pairs.append(row)
                if s["hidden"] or s["deleted"]:
                    row["status"] = "excluded"
                    if found:
                        errors.append("private-object")
                    continue
                if len(found) != 1:
                    errors.append("missing-or-duplicate")
                    continue
                f, e, o = found[0]
                if not remaining or found[0] != remaining[0]:
                    errors.append("order")
                if found[0] in remaining:
                    remaining.remove(found[0])
                ax = o["ax"] or {}
                target = unquote(urljoin(f, e.get("src")))
                row.update(
                    file=f,
                    actual=e.get("alt"),
                    title=e.get("title"),
                    ax=ax,
                    media=target,
                )
                if info["hashes"].get(target) != s["refs"][0]["sha"]:
                    errors.append("wrong-media")
                errors.extend(picture(s, e))
                if s["decorative"]:
                    row["status"] = "conflict" if row["expected"] else "decoration"
                    if ax.get("ignored") != True or min(o["box"][2:]) <= 0:
                        errors.append("decorative-AX-or-visual")
                elif not row["expected"]:
                    row["status"] = "missing-source"
                    if ax.get("role") != "image":
                        errors.append("unknown-invisible")
                else:
                    row["status"] = "label"
                    if (
                        clean(ax.get("name")) != clean(row["expected"])
                        or ax.get("role") != "image"
                    ):
                        errors.append("AX-name")
                    if clean(ax.get("desc")) != clean(row.get("title")):
                        errors.append("AX-description")
                    if s["link"] and not any(
                        l["attrs"].get("href") == s["link"]
                        and (l["ax"] or {}).get("name") == row["expected"]
                        for l in links
                    ):
                        errors.append("link")
                    if locate.norm(row["expected"]) in locate.norm(
                        s["context"]
                    ) or locate.norm(row["expected"]) == locate.norm(s["next"]):
                        row["manual"] = "adjacent-echo"
            if remaining:
                issues.append(["extra-images", len(remaining)])
        if "models" in src or "charts" in src:
            models = src.get("models", src.get("charts"))
            if len(models) != len(graphs):
                issues.append(["graphic-count", len(models), len(graphs)])
            for i, (s, (f, e, o)) in enumerate(zip(models, graphs)):
                err = graph(s, i, e) if "models" in src else chart(s, e)
                ax = o["ax"] or {}
                if (
                    ax.get("role") != "image"
                    or not ax.get("name")
                    or ax.get("name") != e.findtext("{*}title")
                    or ax.get("desc") != e.findtext("{*}desc")
                ):
                    err.append("AX-graphic")
                pairs.append(dict(index=i, file=f, ax=ax, errors=err))
        if key == "fallbacks":
            alternatives = [o["ax"] or {} for f, e, o in graphs + pictures]
            if len(alternatives) != 9 or any(
                x.get("role") != "image" or not x.get("name") for x in alternatives
            ):
                issues.append(["preview-name"])
        if key == "svg":
            for i, s in enumerate(src["objects"]):
                if i >= len(pictures):
                    issues.append(["missing", i])
                    continue
                f, e, o = pictures[i]
                ax = o["ax"] or {}
                ref = next((r for r in s["refs"] if "svg" in r), None)
                expected = s["description"]
                errors = []
                if ref:
                    svg = ref["svg"]
                    if not expected:
                        expected = " — ".join(
                            v
                            for v in [
                                svg["attributes"].get("aria-label") or svg["title"],
                                svg["desc"],
                            ]
                            if v
                        )
                    target = out / "unpacked" / book / unquote(urljoin(f, e.get("src")))
                    if target.suffix != ".svg":
                        errors.append("preview-substitution")
                    else:
                        node = E.parse(str(target)).getroot()
                        errors += refs(node)
                        if any(
                            node.get(k) != v
                            for k, v in svg["attributes"].items()
                            if k.startswith("aria-") or k == "role"
                        ):
                            errors.append("svg-aria")
                        for tag in ["title", "desc"]:
                            if node.findtext("{*}" + tag, "") != svg[tag]:
                                errors.append("svg-" + tag)
                if expected and (
                    e.get("alt") != expected or ax.get("name") != expected
                ):
                    errors.append("external-name")
                pairs.append(
                    dict(
                        index=i,
                        expected=expected,
                        part=s["part"],
                        file=f,
                        ax=ax,
                        errors=errors,
                        status="label" if expected else "missing-source",
                    )
                )
            if len(pictures) != 6:
                issues.append(["picture-count", len(pictures)])
        if key.startswith("C08"):
            items = drawing_audit.output(out / (book + ".epub"))
            objects = [
                o
                for p in pages
                for o in p["objects"]
                if o["tag"] in ["img", "svg"]
                or "docx-textbox" in o["attrs"].get("class", "").split()
            ]
            assert len(items) == len(objects)
            for row in drawing_audit.compare(src["drawings"], items):
                obj = objects[row["dom"]]
                row.update(ax=obj["ax"], status="geometry-and-anchor-only", errors=[])
                if "children" in src["drawings"][row["object"] - 1]:
                    row["pictureLayer"] = objects[row["dom"] + 1]["ax"]
                pairs.append(row)
            counts["drawings-positioned"] = len(pairs)
            counts["textboxes"] = sum(
                "docx-textbox" in o["attrs"].get("class", "").split() for o in objects
            )
        for p in pairs:
            if p["errors"]:
                issues.append([p.get("anchor", p.get("index")), p["errors"]])
        for m in metadata(info["meta"]):
            issues.append(["unverified", m])
        counts["issues"] = len(issues)
        totals.update(counts)
        records[book] = dict(
            counts=counts, issues=issues, pairs=pairs, keyboard=keyboard
        )
    dump(out / "ace-findings.json", ace)
    dump(out / "audit.json", records)
    dump(
        out / "counts.json",
        dict(
            total=totals,
            ace=rules,
            formula=Counter(r["verdict"] for r in read(out / "math.json")),
        ),
    )
    print(out, totals, rules)
    for k, v in records.items():
        if v["issues"]:
            print(k, len(v["issues"]), str(v["issues"][:2])[:125])


if __name__ == "__main__":
    audit(Path(sys.argv[1]))
