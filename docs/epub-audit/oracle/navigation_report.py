"""Verify both runs and package compact evidence without copying input books."""
import csv, hashlib, json, shutil, sys
from pathlib import Path
from zipfile import ZipFile

base = Path(sys.argv[1])
report = base / "report"
report.mkdir(exist_ok=True)


def read(folder, name):
    return json.loads((folder / (name + ".json")).read_text())


def digest(b):
    return hashlib.sha256(b).hexdigest()


hashes = {}
for phase in ["before", "after"]:
    folder = base / phase
    dest = report / phase
    dest.mkdir(exist_ok=True)
    jobs = read(folder, "jobs")
    clicks = read(folder, "clicks")
    assert len(clicks) == 96 and all(x["ok"] for x in clicks)
    assert len(read(folder, "links")) == 4
    assert len(read(folder, "negative")) == 8
    assert len(list(folder.glob("*.png"))) == 24
    for key, refs in jobs.items():
        assert all(r["state"] in ("ok", "external") for r in refs)
        assert {i for i, r in enumerate(refs) if r["state"] == "ok"} == {
            c["i"] for c in clicks if c["key"] == key
        }
        if key.startswith("Nav"):
            assert {
                (c["width"], c["font"])
                for c in clicks
                if c["key"] == key and c["i"] == 0
            } == {(w, f"{px}px") for w in (320, 390, 768) for px in (16, 20, 24, 32)}
    hashes[phase] = {}
    for f in folder.glob("*.epub"):
        with ZipFile(f) as z:
            for name in sorted(z.namelist()):
                if name.endswith((".xhtml", ".css", ".opf", ".ncx")):
                    hashes[phase][f.stem + "/" + name] = digest(z.read(name))
    for f in folder.glob("*.png"):
        hashes[phase][f.name] = digest(f.read_bytes())
        shutil.copy(f, dest)
    for name in ("summary", "clicks", "negative", "links", "jobs", "spine"):
        (dest / (name + ".json")).write_text(
            (folder / (name + ".json")).read_text().replace(str(folder) + "/", "")
        )
    assert all(r["exit"] == 0 for r in read(folder, "summary")["results"])
    if phase == "before":
        baseline = jobs
    else:
        assert baseline == jobs
assert hashes["before"].keys() == hashes["after"].keys()
diff = [k for k, v in hashes["before"].items() if hashes["after"][k] != v]
assert all(k.endswith((".opf", ".ncx")) for k in diff), diff
(report / "comparison.json").write_text(
    json.dumps(dict(changed=diff, sha256=hashes), ensure_ascii=False, indent=2)
)


def observed(key, i):
    r = jobs[key][i]
    c = next((x for x in clicks if x["key"] == key and x["i"] == i), None)
    return f"{r['file']} [{r['display']}] → {r['href']} {r['actual']}" + (
        f" y={c['y']} scroll={c['scroll']}" if c else ""
    )


with (report / "navigation.csv").open("w", encoding="utf-8-sig", newline="") as stream:
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(
        [
            "样本",
            "word/document.xml 零基段落",
            "类型",
            "源引用上下文",
            "目标名",
            "目标段落",
            "原稿依据",
            "docx-js",
            "Go",
            "判定",
            "原因",
            "证据",
        ]
    )
    for key, refs in jobs.items():
        if not key.endswith("-js"):
            continue
        for i, r in enumerate(refs):
            reason = "URI 与关系一致" if r["state"] == "external" else "点击落点与原稿一致"
            if r.get("depth"):
                reason += f"，目录深度 {r['depth']}"
            if r["name"].startswith("_Toc") and r["p"] < 9:
                reason += "，允许省略目录纸页码"
            writer.writerow(
                [
                    key[:-3],
                    r["p"],
                    r["kind"],
                    r["source"],
                    r["name"],
                    r["target"],
                    r["expected"],
                    observed(key, i),
                    observed(key[:-2] + "go", i),
                    "通过",
                    reason,
                    f"after/jobs.json {key[:-3]}-{{js,go}}[{i}]",
                ]
            )
