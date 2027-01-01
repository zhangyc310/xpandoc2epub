"""Use chart XML + XLSX, never the other converter, as reference."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "oracle"))
import chart_audit as charts
from zipfile import ZipFile
from lxml import etree as E


def check(src, title, desc):
    issues = []
    if title != src["title"]:
        issues.append("chart-title")
    parts = desc.split("; ")
    if len(parts) != len(src["series"]):
        issues.append("series-count")
    for s, part in zip(src["series"], parts):
        expected = [s["kind"]]
        for k in s["axes"]:
            ax = src["axes"][k]
            expected.append((ax["side"] + " " + ax["title"]).strip())
        expected.append(s["label"])
        expected.extend(f"{x} = {y}" for x, y in zip(s["x"], s["y"]))
        if ", ".join(expected) != part:
            issues.append([expected, part])
    return issues


if __name__ == "__main__":
    original = list(charts.source(next(Path("probe").glob("C09-*.docx"))))
    for engine in ["js", "go"]:
        with ZipFile(next(Path(sys.argv[1]).glob("C09-*-" + engine + ".epub"))) as z:
            nodes = [
                e
                for f in z.namelist()
                if f.endswith(".xhtml")
                for e in E.fromstring(z.read(f)).iter("{*}svg")
                if "docx-chart-svg" in e.get("class", "")
            ]
            assert len(nodes) == len(original)
            for s, e in zip(original, nodes):
                assert e.get("role") == "img"
                issues = check(s, e.findtext("{*}title"), e.findtext("{*}desc", ""))
                assert not issues, issues
            print(engine, len(nodes))
