"""Compare ZIP members and same-setting screen captures without altering either run."""
import csv, sys, json
from pathlib import Path
from zipfile import ZipFile
from PIL import Image, ImageChops

old, new = map(Path, sys.argv[1:3])
writer = csv.writer(sys.stdout, lineterminator="\n")
writer.writerow(["artifact", "changed members or pixel bounding box"])
for suite in ("books", "math"):

    def inputs(d):
        return [
            (r["inputSha256"], r["engine"])
            for r in json.loads((d / suite / "summary.json").read_text())["results"]
        ]

    assert sorted(inputs(old)) == sorted(inputs(new))
    for path in sorted((old / suite).glob("*.epub")):
        key = path.relative_to(old)
        with ZipFile(path) as a, ZipFile(new / key) as b:
            diff = [
                name
                for name in sorted(set(a.namelist() + b.namelist()))
                if name not in a.namelist()
                or name not in b.namelist()
                or a.read(name) != b.read(name)
            ]
            writer.writerow([key, " ".join(diff) or "same"])
for base in ("views", "fallback/views", "workbooks"):
    for path in sorted((old / base).glob("*.png")):
        key = path.relative_to(old)
        a, b = [Image.open(run / key).convert("RGB") for run in (old, new)]
        size = tuple(map(max, zip(a.size, b.size)))
        rect = (0, 0, *size)
        writer.writerow(
            [key, ImageChops.difference(a.crop(rect), b.crop(rect)).getbbox() or "same"]
        )
