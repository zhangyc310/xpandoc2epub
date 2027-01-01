from chart_test import Path, sys, ZipFile, E
import relation_audit


def relations(model, canvas):
    nodes, edges = model
    return [
        " ".join(
            [
                nodes[e["start"]]["text"],
                "指向"
                if canvas
                else "的助理是"
                if nodes[e["end"]]["role"] == "asst"
                else "下设",
                nodes[e["end"]]["text"],
            ]
        )
        for e in edges
    ]


if __name__ == "__main__":
    for key in ("graph", "loop"):
        models = relation_audit.model(
            Path("docs/epub-audit/relations") / (key + ".docx")
        )
        for engine in ["go", "js"]:
            with ZipFile(Path(sys.argv[1]) / (key + "-" + engine + ".epub")) as z:
                svgs = [
                    e
                    for f in z.namelist()
                    if f.endswith(".xhtml")
                    for e in E.fromstring(z.read(f)).iter("{*}svg")
                ]
                assert len(svgs) == 2
                for i, e in enumerate(svgs):
                    assert e.get("role") == "img" and e.findtext("{*}title")
                    actual = e.findtext("{*}desc").split("；")
                    expected = relations(models[i], i)
                    assert sorted(expected) == sorted(actual)
                    for n in models[i][0].values():
                        prefix = n["text"] + " "
                        assert [x for x in actual if x.startswith(prefix)] == [
                            x for x in expected if x.startswith(prefix)
                        ]
                print(key, engine, "ok")
