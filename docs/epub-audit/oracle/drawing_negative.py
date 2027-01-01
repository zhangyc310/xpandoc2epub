"""Mutate unpacked object models in memory, keeping both books intact."""
from drawing_audit import source, output, hierarchy, compare, Path, sys
from copy import deepcopy


def reject(fn, case):
    try:
        fn()
    except AssertionError:
        return
    raise AssertionError("undetected " + case)


def test(folder):
    src = source(next(Path("probe").glob("C08-*.docx")))
    nodes = dict(root="", a="A", b="B")
    edges = [("root", "a", 0), ("a", "b", 0)]
    assert [n["depth"] for n in hierarchy("root", nodes, edges)] == [1, 2]
    reject(lambda: hierarchy("root", nodes, edges + [("root", "b", 1)]), "two parents")
    books = list(folder.glob("C08-*.epub"))
    assert len(books) == 2
    for book in books:
        original = output(book)
        list(compare(src, original))
        for case in [
            "missing",
            "duplicate",
            "anchor",
            "image",
            "marker",
            "textbox",
            "smart",
            "group",
        ]:
            items = deepcopy(original)
            if case == "missing":
                items.pop()
            elif case == "duplicate":
                items.append(items[-1])
            elif case == "anchor":
                items[0] = (items[0][0], "", *items[0][2:])
            elif case == "image":
                items[0] = (*items[0][:3], "bad")
            elif case == "marker":
                next(
                    n for n in items[30][0].iter() if n.get("marker-end") is not None
                ).attrib.pop("marker-end")
            elif case == "textbox":
                items[41][0].clear()
            elif case == "smart":
                a, b, c = items[43][0].findall("g")
                a.find("text").text = b.findtext("text")
            else:
                next(n for n in items[35][0].iter("g") if n.get("transform")).set(
                    "transform", "translate(9999 9999)"
                )
            reject(lambda: list(compare(src, items)), case)
    print("8 mutations per engine rejected, tree checks passed")


if __name__ == "__main__":
    test(Path(sys.argv[1]))
