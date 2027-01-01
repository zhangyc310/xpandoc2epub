"""Fail closed on a missing size, engine, formula or wheel interaction."""
import csv, json, sys
from pathlib import Path
from itertools import product


def read(path):
    with path.open() as f:
        return list(csv.DictReader(f))


def key(r):
    return tuple(r[k] for k in ("engine", "book", "story", "index", "width", "percent"))


def verify(folder, baseline=False):
    rows = read(folder / "results.csv")
    wheels = read(folder / "wheel.csv")
    index = read(folder / "audit.csv")
    summary = json.loads((folder / "summary.json").read_text())
    assert len(summary["results"]) == 12 and all(
        not r["exit"] and not r["counts"] for r in summary["results"]
    )
    assert len(index) == 109 and all(r["verdict"] == "ok" for r in index)
    expected = {
        (e, r["book"], r["story"], r["index"], w, p)
        for r, e, w, p in product(
            index, ["js", "go"], ["320", "390", "768"], ["100", "150", "200"]
        )
    }
    assert len(rows) == len(expected) == 1962 and {key(r) for r in rows} == expected
    assert all(r["px"] == str(16 * int(r["percent"]) // 100) + "px" for r in rows)
    scroll = {key(r): r["travel"] for r in rows if int(r["travel"])}
    assert len(wheels) == len(scroll) and scroll == {
        key(r): r["expected"] for r in wheels
    }
    assert all(
        abs(float(r["end"]) - float(r["expected"])) <= 1 and float(r["start"]) <= 1
        for r in wheels
    )
    diff = read(Path(__file__).resolve().parents[1] / "math/mtef/display.csv")
    assert len(diff) == 51
    for d in diff:
        selection = [
            r
            for r in rows
            if r["difference"] == "true"
            and all(d[k] == r[k] for k in ("book", "story", "index"))
        ]
        assert len(selection) == 18
        for engine in ["js", "go"]:
            cases = [r for r in selection if r["engine"] == engine]
            errors = [
                r["width"] + "@" + r["percent"] + "% " + r["issues"]
                for r in cases
                if r["issues"] != "ok"
            ]
            d[engine + "_issues"] = " / ".join(errors) or "ok"
            d[engine + "_scroll"] = sum(int(r["travel"]) > 0 for r in cases)
            d[engine + "_height_320_200"] = next(
                r["height"]
                for r in cases
                if r["width"] == "320" and r["percent"] == "200"
            )
    with (folder / "display.csv").open("w") as f:
        writer = csv.DictWriter(f, fieldnames=list(diff[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(diff)
    bad = [r for r in rows if r["issues"] != "ok"]
    print(folder, len(rows), "cases", len(wheels), "wheel tests", len(bad), "flagged")
    if not baseline:
        assert not bad, bad[:3]


if __name__ == "__main__":
    verify(Path(sys.argv[1]), "--baseline" in sys.argv)
