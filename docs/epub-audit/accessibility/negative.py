"""Mutate fresh DOM copies and require a new finding, with a clean control per case."""
from copy import deepcopy
from audit import *


def exercise(out):
    src = read(out / "source.json")
    results = []
    for engine in ["js", "go"]:

        def chapter(key):
            return E.parse(
                str(
                    next((out / "unpacked" / (key + "-" + engine)).rglob("ch001.xhtml"))
                )
            ).getroot()

        def test(case, base, check, mutate):
            control = check(base)
            data = deepcopy(base)
            mutate(data)
            actual = check(data)
            results.append(
                dict(
                    engine=engine,
                    case=case,
                    injected=1,
                    detected=int(bool(actual) and not control),
                    missed=int(not actual),
                    falsePositive=int(bool(control)),
                    control=control,
                    actual=actual,
                )
            )

        s = src["word"]["objects"]
        root = chapter("word")
        images = list(root.iter("{*}img"))

        def pics(x):
            return [err for i, e in enumerate(x) for err in picture(s[i], e)]

        def swap(x):
            x[0].set("alt", images[1].get("alt"))
            x[1].set("alt", images[0].get("alt"))

        for case, mut in [
            ("delete-alt", lambda x: x[0].attrib.pop("alt")),
            ("wrong-alt", lambda x: x[0].set("alt", "错误")),
            ("swap", swap),
            ("decorative", lambda x: x[0].set("role", "presentation")),
            ("expose", lambda x: x[6].set("alt", "ornament")),
            ("filename", lambda x: x[0].set("alt", "image1.png")),
            ("echo", lambda x: x[0].set("title", x[0].get("alt"))),
            ("aria-hidden", lambda x: x[0].set("aria-hidden", "true")),
        ]:
            test(case, images[:8], pics, mut)
        svg = list(chapter("loop").iter("{*}svg"))

        def graphCheck(x):
            return [
                error
                for i, e in enumerate(x)
                for error in graph(src["loop"]["models"][i], i, e)
            ]

        def replace(e, old, new):
            desc = e.find("{*}desc")
            assert old in desc.text
            desc.text = desc.text.replace(old, new, 1)

        for case, mut in [
            ("svg-title", lambda x: x[0].remove(x[0].find("{*}title"))),
            ("svg-desc", lambda x: x[0].remove(x[0].find("{*}desc"))),
            ("node", lambda x: next(x[0].iter("{*}text")).clear()),
            ("parent", lambda x: replace(x[0], "研发 下设 测试", "运营 下设 测试")),
            ("reverse", lambda x: replace(x[1], "修订 指向 校验", "校验 指向 修订")),
        ]:
            test(case, svg, graphCheck, mut)
        ref = deepcopy(svg[0])
        for k, v in [("title", "aria-labelledby"), ("desc", "aria-describedby")]:
            ref.find("{*}" + k).set("id", k)
            ref.set(v, k)
            test(v, ref, refs, lambda e: e.set(v, "unresolved"))
        test("duplicate-id", ref, refs, lambda e: e.find("{*}desc").set("id", "title"))
        ch = next(chapter("C09-图表").iter("{*}svg"))

        def series(e):
            return chart(src["C09-图表"]["charts"][0], e)

        test(
            "series",
            ch,
            series,
            lambda e: replace(e, e.findtext("{*}desc").split("; ")[0] + "; ", ""),
        )
        test("value", ch, series, lambda e: replace(e, "120", "121"))
        expr = next(chapter("structures").iter("{*}math")).getparent()

        def mathCheck(p):
            return formula(p.find("{*}math"))

        test("math-structure", expr, mathCheck, lambda p: p.find("{*}math").clear())
        test("math-preview", expr, mathCheck, lambda p: p.append(deepcopy(images[0])))
        fig = E.Element("figure")
        fig.append(deepcopy(images[0]))
        test(
            "caption",
            fig,
            lambda f: picture(s[0], f[0]),
            lambda f: setattr(E.SubElement(f, "figcaption"), "text", f[0].get("alt")),
        )
        for idx in [17, 18]:
            test(
                "privacy-" + str(idx + 1),
                root,
                lambda e: private(e, s),
                lambda e: next(e.iter("{*}img")).set("alt", s[idx]["description"]),
            )
        opf = E.parse(
            str(next((out / "unpacked" / ("word-" + engine)).rglob("*.opf")))
        ).getroot()

        def claim(e):
            E.SubElement(
                e.find("{*}metadata"), "meta", property="dcterms:conformsTo"
            ).text = "WCAG 2.2 AAA"

        test(
            "metadata",
            opf,
            lambda e: metadata(
                [(x.get("property"), x.text) for x in e.iter("{*}meta")]
            ),
            claim,
        )
    dump(out / "negative.json", results)
    print("injected", len(results), "detected", sum(x["detected"] for x in results))
    for x in results:
        if not x["detected"]:
            print(x)
    assert all(x["detected"] for x in results)


if __name__ == "__main__":
    exercise(Path(sys.argv[1]))
