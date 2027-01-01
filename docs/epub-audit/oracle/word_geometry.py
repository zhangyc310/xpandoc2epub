"""Use the frozen Word PDF clipping paths, independent of converter and OOXML math."""
from pathlib import Path
import json, re, sys, zlib
import numpy as np

base = Path(__file__).resolve().parents[1] / "geometry/word"


def operators(name):
    raw = (base / (name + ".pdf")).read_bytes()
    return " ".join(zlib.decompress(raw.split(b"stream\n")[1]).decode("latin1").split())


def measure(folder):
    clips = re.findall(
        r"([0-9. ]+m [0-9. ]+l [0-9. ]+l [0-9. ]+l h W n)", operators("tiles")
    )
    assert len(clips) == 18
    ref = np.array(
        [list(map(float, re.findall(r"[\d.]+", c))) for c in clips[::3]]
    ).reshape(6, 4, 2) * [1, -1]
    rows = json.loads((folder / "views.json").read_text())["rows"]
    results = []
    for k in range(0, len(rows), 12):
        batch = rows[k : k + 6]
        actual = []
        for row in batch:
            s = row["scene"]
            actual.append(
                (np.array(row["quad"]).reshape(4, 2) - [s["left"], s["top"]])
                * 3600000
                / 12700
                / s["width"]
            )
        for i in [0, 3]:
            # Fit translation only: Word page margins and text advance differ.
            delta = np.array(actual[i : i + 3]) - ref[i : i + 3]
            err = np.max(abs(delta - delta.mean(axis=(0, 1))), axis=(1, 2))
            results.append(
                [batch[0][x] for x in ["engine", "width", "zoom"]] + [i, *err]
            )
    assert len(results) == 48
    return results


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    rows = measure(folder)
    print(rows[:2], max(max(r[4:]) for r in rows))
    if "--before" not in sys.argv:
        assert max(max(r[4:]) for r in rows) < 0.2


def chart(svg):
    """Word's five filled rectangles and four stroked orthogonal routes in PDF points."""
    pdf = operators("ports")
    boxes = re.findall(
        r"0.08235294 0.3764706 0.5098040 sc ([0-9. ]+m [0-9. ]+l [0-9. ]+l [0-9. ]+l h) f",
        pdf,
    )
    routes = re.findall(
        r"0.00007874016 0 0 -0.00007874016 ([0-9.]+) ([0-9.]+) cm ([0-9 ml]+) S", pdf
    )[:4]
    assert len(boxes) == 5 and len(routes) == 4

    def pairs(s):
        return np.array(list(map(float, re.findall(r"[0-9.]+", s)))).reshape(-1, 2)

    ref = {}
    for label, box in zip(["总部", "研发", "测试", "运营", "助理"], boxes):
        p = pairs(box)
        ref[label] = [p[0, 0], -p[0, 1], p[1, 0] - p[0, 0], p[0, 1] - p[2, 1]]
    actual = {}
    for group in svg.findall("{*}g"):
        rect = group.find("{*}rect")
        text = group.find("{*}text")
        assert (
            rect.get("fill").upper() == "#156082"
            and text.get("fill").upper() == "#FFFFFF"
        )
        actual[text.text] = [float(rect.get(k)) for k in ("x", "y", "width", "height")]
    assert actual.keys() == ref.keys() and len(svg.findall("{*}g")) == 5
    offset = np.array(ref["总部"][:2]) - actual["总部"][:2]
    node_errors = {
        k: float(max(abs(np.array(actual[k]) + [*offset, 0, 0] - v)))
        for k, v in ref.items()
    }
    paths = [
        pairs(p.get("d")) + offset
        for p in svg.findall("{*}path")
        if p.get("stroke") != "none"
    ]
    assert len(paths) == 4
    errors = []
    for x, y, steps in routes:
        expected = pairs(steps) / 12700 + [float(x), -float(y)]
        errors.append(
            min(
                float(np.max(abs(expected - path)))
                for path in paths
                if path.shape == expected.shape
            )
        )
    assert max([*node_errors.values(), *errors]) < 0.35, (node_errors, errors)
    return {"nodesPt": node_errors, "pathsPt": errors}
