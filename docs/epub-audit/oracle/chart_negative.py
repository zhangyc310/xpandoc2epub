"""Mutation checks on the actual generated SVGs. Never alter the EPUBs."""
from chart_audit import ET, Path, sys, reference, source, svgs, compare
from copy import deepcopy


def reject(fn, case):
    try:
        fn()
    except AssertionError:
        return
    raise AssertionError("undetected " + case)


def test(folder):
    doc = next(Path("probe").glob("C09-*.docx"))
    charts = list(source(doc))
    ref = ET.fromstring(
        '<numRef><f>Sheet1!$B$2</f><numCache><ptCount val="1"/><pt idx="0"><v>120</v></pt></numCache></numRef>'
    )
    reject(lambda: reference(ref, {"Sheet1": {"B2": "121"}}, []), "worksheet conflict")
    for path in folder.glob("*.epub"):
        roots = list(svgs(path))
        cases = [
            (1, "bar height", lambda s: s.findall("rect")[1].set("height", "4")),
            (2, "stack offset", lambda s: s.findall("rect")[5].set("x", "15")),
            (3, "missing line", lambda s: s.remove(s.find("path"))),
            (3, "marker", lambda s: s.find("circle").set("cx", "20")),
            (
                4,
                "secondary axis",
                lambda s: setattr(
                    next(n for n in s.findall("text") if n.text == "10%"), "text", "11%"
                ),
            ),
            (4, "legend", lambda s: setattr(s.findall("text")[-1], "text", "其他系列")),
            (
                5,
                "percentage",
                lambda s: setattr(s.findall("text")[1], "text", "产品甲：41%"),
            ),
            (
                6,
                "hole size",
                lambda s: s.find("path").set(
                    "d",
                    s.find("path").get("d").rsplit(" A ", 1)[0] + " A 1 1 0 0 0 0 0 Z",
                ),
            ),
            (7, "scatter x", lambda s: s.find("circle").set("cx", "1")),
            (7, "duplicated fit", lambda s: s.append(deepcopy(s.find("path")))),
        ]
        for i, name, change in cases:
            svg = deepcopy(roots[i - 1])
            compare(charts[i - 1], svg)
            change(svg)
            reject(lambda: compare(charts[i - 1], svg), name)
    print("worksheet and SVG mutation checks passed")


if __name__ == "__main__":
    test(Path(sys.argv[1]))
