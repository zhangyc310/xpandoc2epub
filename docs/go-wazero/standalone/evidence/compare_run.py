"""Re-run the original CLI and compare every EPUB entry to the isolated Go binary."""
import hashlib, json, os, shutil, subprocess, sys, tempfile, zipfile
from pathlib import Path

here = Path(__file__).resolve().parent.parent
root = here.parents[2]
prev = here.parent / "enhanced"
cases = (prev/"cases.txt").read_text().splitlines()
if "--all" not in sys.argv:
    cases = [c for c in cases if c.startswith("tests/")]

with tempfile.TemporaryDirectory() as temp:
    out = Path(temp)
    listing = out/"cases.txt"
    listing.write_text("\n".join(cases)+"\n")
    exe = out/"xpandoc"
    shutil.copy2(here/"xpandoc",exe)
    subprocess.run(["bash","cli.sh",out,listing],cwd=prev,check=True)
    for file in cases:
        key = Path(file).stem
        go = out/key/"go"
        go.mkdir()
        opts = ["--note-preview"] if key.startswith("C11-") else []
        subprocess.run([exe,root/file,"-o",go/"output.epub","--report",go,*opts],
                       cwd=out,env={**os.environ,"PATH":""},check=True)
        # Adapt the comparison input layout. Filter hashes refer to the build inputs.
        shutil.copytree(here/"assets/filters",go/"filters")
        shutil.copyfile(root/file,go/"input.docx")
        events = json.loads((go/"diagnostics.json").read_text())["events"]
        (go/"B.log").write_text(json.dumps(events,separators=(",",":")))
        (go/"C.log").write_text("")
    comparison=subprocess.run([sys.executable,"compare.py",out,listing],cwd=prev)
    summary=json.loads((out/"comparison.json").read_text())
    for row in summary["cases"].values():
        del row["writerLog"],row["warnings"]
    summary["standaloneSHA256"]=hashlib.sha256(exe.read_bytes()).hexdigest()
    target="parity-all.json" if "--all" in sys.argv else "parity-tracked.json"
    (here/"evidence"/target).write_text(json.dumps(summary,ensure_ascii=False,indent=2)+"\n")
    comparison.check_returncode()
