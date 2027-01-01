"""Gate only the bounded corpus. Report Ace separately, including unresolved findings."""
from audit import *

out = Path(sys.argv[1])
books = read(out / "summary.json")
src = read(out / "source.json")
assert len(books["results"]) == 22
for b in books["results"]:
    k = b["sample"] + "-" + b["engine"]
    assert b["inputSha256"] == src[b["sample"]]["sha"]
    assert b["epubSha256"] == sha((out / (k + ".epub")).read_bytes())
    assert b["exit"] == 0 and not read(out / (k + ".json"))["messages"]
    assert (
        read(out / (k + ".ace") / "report.json")["earl:assertedBy"]["doap:name"]
        == "DAISY Ace"
    )
r = read(out / "counts.json")
assert r["formula"] == {"ok": 93}
c = r["total"]
assert c["issues"] == 0 and c["math"] == c["AX:MathMLMath"] == 164
assert c["views"] == 288 and not any(
    c.get("view:" + k) for k in ["broken", "viewport", "label"]
)
for key, n in [
    ("color-contrast", 130),
    ("scrollable-region-focusable", 36),
    ("metadata-accessibilitysummary", 22),
    ("metadata-accessmodesufficient", 22),
    ("epub-type-has-matching-role", 3),
]:
    assert r["ace"].get(key, 0) <= n, (key, r["ace"])
assert sum(r["ace"].values()) <= 213 and not set(r["ace"]) - {
    "color-contrast",
    "scrollable-region-focusable",
    "metadata-accessibilitysummary",
    "metadata-accessmodesufficient",
    "epub-type-has-matching-role",
}
assert len(read(out / "negative.json")) == 48
for engine in ["js", "go"]:
    rows = read(out / "audit.json")
    assert (
        sum(row.get("status") == "label" for row in rows["word-" + engine]["pairs"])
        == 14
    )
    assert (
        len(rows["word-" + engine]["keyboard"]) == 1
        and rows["word-" + engine]["keyboard"][0]["start"][0]
    )
    assert len(rows["C08-图片与绘图-" + engine]["pairs"]) == 51
    tests = [
        t for t in rows["public-samples-" + engine]["keyboard"] if t["start"][2] > 1
    ]
    assert tests and all(t["start"][0] and t["end"][1] > 0 for t in tests)
print("Bounded checks passed. Remaining Ace findings:", dict(r["ace"]))
