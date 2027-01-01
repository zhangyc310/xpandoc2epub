"""Static rules also used on modified copies. Never infer a description from a filename."""
import re
from collections import Counter
from lxml import etree as E
from graph_test import relations
from chart_test import check


def clean(s):
    return " ".join((s or "").split())


def ignored(e):
    return any(
        n.get("aria-hidden") == "true" or n.get("hidden") is not None
        for n in [e, *e.iterancestors()]
    )


def refs(root):
    ids = Counter(root.xpath("//@id"))
    errors = ["duplicate-id:" + k for k, v in ids.items() if v > 1]
    for e in root.iter():
        for a in [
            "aria-labelledby",
            "aria-describedby",
            "aria-details",
            "aria-controls",
            "aria-owns",
        ]:
            for k in e.get(a, "").split():
                if ids[k] != 1:
                    errors.append(a + ":" + k)
        for value in e.attrib.values():
            for k in re.findall(r"url\(\s*#([\w.-]+)\s*\)", value):
                if not ids[k]:
                    errors.append("svg-ref:" + k)
    return errors


def picture(s, e):
    if e is None:
        return ["missing-object"]
    alt = clean(e.get("alt"))
    expected = clean(s["description"] or s["title"])
    errors = []
    if "alt" not in e.attrib:
        errors.append("alt-absent")
    if s["decorative"]:
        if alt or any(e.get(k) for k in ["title", "aria-label", "aria-labelledby"]):
            errors.append("decorative-exposed")
        return errors
    if ignored(e) or e.get("role") in ["none", "presentation"]:
        errors.append("meaningful-hidden")
    if expected and alt != expected:
        errors.append("wrong-alt" if alt else "lost-alt")
    if not expected and not alt:
        errors.append("unknown-treated-decorative")
    if re.fullmatch(
        r"(?i)(?:picture|image|shape|object|图片|图示)\s*\d+|[^/]+\.(png|jpe?g|svg|gif)",
        alt,
    ):
        errors.append("internal-name")
    if alt and (alt == clean(e.get("title")) or alt == clean(e.get("aria-label"))):
        errors.append("duplicate-label")
    if (
        s["description"]
        and s["title"]
        and s["description"] != s["title"]
        and clean(e.get("title")) != clean(s["title"])
    ):
        errors.append("title-lost")
    if alt and any(
        clean("".join(x.itertext())) == alt
        for x in e.xpath(
            'ancestor::*[local-name()="figure"][1]/*[local-name()="figcaption"]'
        )
    ):
        errors.append("caption-echo")
    return errors


def graph(model, idx, svg):
    title = svg.findtext("{*}title")
    desc = svg.findtext("{*}desc", "")
    errors = []
    if not title:
        errors.append("svg-title")
    if not desc:
        errors.append("svg-desc")
    if ignored(svg) or svg.get("role") != "img":
        errors.append("graph-role")
    labels = [clean("".join(x.itertext())) for x in svg.iter("{*}text")]
    if Counter(labels) != Counter(n["text"] for n in model[0].values()):
        errors.append("node")
    expected = relations(model, idx)
    if sorted(expected) != sorted(desc.split("；")):
        errors.append("edge")
    for node in model[0].values():
        prefix = node["text"] + " "
        if [x for x in expected if x.startswith(prefix)] != [
            x for x in desc.split("；") if x.startswith(prefix)
        ]:
            errors.append("connection-order")
            break
    return errors


def chart(s, svg):
    return check(s, svg.findtext("{*}title"), svg.findtext("{*}desc", ""))


def formula(e):
    errors = []
    if ignored(e) or any(e.get(k) for k in ["role", "aria-label", "aria-labelledby"]):
        errors.append("math-overridden")
    if (
        not len(e)
        or e.find(".//{*}mtd") is None
        and not any(
            E.QName(n).localname in ("mi", "mn", "mo", "mtext", "ms") for n in e.iter()
        )
    ):
        errors.append("math-empty")
    parent = e.getparent()
    if parent is not None and (
        parent.get("data-math-status") == "converted"
        or "math" in parent.get("class", "")
    ):
        if any(
            not ignored(n)
            for n in parent.xpath('.//*[local-name()="img" or local-name()="svg"]')
        ):
            errors.append("duplicate-preview")
    return errors


def private(root, source):
    tokens = [
        p["description"]
        for p in source
        if (p["hidden"] or p["deleted"]) and p["description"]
    ]
    return ["private-label" for v in root.xpath("//@*") if any(t in v for t in tokens)]


def metadata(meta):
    return [
        k + "=" + str(v)
        for k, v in meta
        if k in ["dcterms:conformsTo", "schema:accessModeSufficient"]
        or (k == "schema:accessibilityHazard" and v == "none")
        or (k == "schema:accessibilityFeature" and v == "alternativeText")
    ]
