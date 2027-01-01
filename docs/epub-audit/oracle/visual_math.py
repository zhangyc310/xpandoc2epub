"""Build the numbered stress case and index the two fixed EPUB corpora."""
from pathlib import Path
import csv, json, sys, re
from zipfile import ZipFile
from math_audit import audit, write, LEGACY
from math_complex import build


def sample(root):
    build(root / "Complex.docx")
    src = next(Path("probe").glob("C13*.docx"))
    with ZipFile(src) as z:
        data = {name: z.read(name) for name in z.namelist()}
    s = data["word/document.xml"].decode()

    def run(t):
        return "<m:r><m:t>" + t + "</m:t></m:r>"

    long = run("+".join("x" + str(i) for i in range(1, 21)))
    matrix = (
        "<m:m>"
        + "".join(
            "<m:mr>"
            + "".join("<m:e>" + run(str(100 * i + j)) + "</m:e>" for j in range(10))
            + "</m:mr>"
            for i in range(1, 5)
        )
        + "</m:m>"
    )
    array = "<m:eqArr><m:e>" + long + "</m:e><m:e>" + run("a=b+c") + "</m:e></m:eqArr>"
    para = s[
        s.rindex("<w:p ", 0, s.index("(1)")) : s.index("</w:p>", s.index("(1)")) + 6
    ]
    numbered = re.sub(
        "<m:oMath>.*?</m:oMath>", "<m:oMath>" + long + "</m:oMath>", para
    ).replace("(1)", "(123)")
    body = numbered + "".join(
        "<w:p><w:r><w:t>Start</w:t></w:r><m:oMath>"
        + m
        + "</m:oMath><w:r><w:t>End</w:t></w:r></w:p>"
        for m in (matrix, array, long)
    )
    data["word/document.xml"] = (
        s.split("<w:body>")[0] + "<w:body>" + body + "</w:body></w:document>"
    ).encode()
    with ZipFile(root / "Wide.docx", "w") as z:
        for k, v in data.items():
            z.writestr(k, v)


def prepare(folder):
    base = Path(__file__).resolve().parents[1] / "math/mtef"
    with (base / "display.csv").open() as f:
        diff = {(r["book"], r["story"], int(r["index"])) for r in csv.DictReader(f)}
    rows = []
    for src in [
        folder.parent / "Wide.docx",
        folder.parent / "Complex.docx",
        next(Path("probe").glob("C13*.docx")),
        *[
            LEGACY / (b + ".docx")
            for b in ("extensions", "structures", "public-samples")
        ],
    ]:
        paths = [folder / (src.stem + "-" + e + ".epub") for e in ("js", "go")]
        for path in paths:
            with ZipFile(path) as z:
                for k in z.namelist():
                    if k.endswith((".xhtml", ".css", ".woff", ".woff2", ".ttf")):
                        z.extract(k, folder / path.stem)
        for r in audit(src, paths):
            r["difference"] = (r["book"], r["story"], r["index"]) in diff
            rows.append(r)
    assert sum(r["difference"] for r in rows) == 51
    write(folder / "audit.csv", rows)
    (folder / "index.json").write_text(json.dumps(rows, ensure_ascii=False))


if __name__ == "__main__":
    (sample if sys.argv[1] == "sample" else prepare)(Path(sys.argv[2]))
