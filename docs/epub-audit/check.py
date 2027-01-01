"""From xpandoc root: python3 docs/epub-audit/check.py OUT [sample ...]."""
import concurrent.futures as cf
from pathlib import Path
import subprocess as sp, hashlib, sys, os, json, collections

out = Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True,parents=True)
jar = Path(os.environ.get('EPUBCHECK_JAR',Path.home()/'.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar'))
go = Path('docs/go-wazero/standalone/xpandoc')
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
assert sha(jar)=='f7f96617c929371821609b88c8484d6dc9f24fe916499863c46094c5fb778a65'
wasm=sha(Path('dist/pandoc.wasm'))
assert wasm==json.loads(Path('dist/manifest.json').read_text())['sha256']
flags=["--note-preview"] if sys.argv[2:3]==["--note-preview"] else []
if sys.argv[2+len(flags):3+len(flags)] in (["--embed-fonts=true"], ["--embed-fonts=false"]):
    flags.append(sys.argv[2+len(flags)])
samples=list(map(Path,sys.argv[2+len(flags):])) or sorted(Path('probe').glob('C??-*.docx'))
assert samples and len(set(p.stem for p in samples))==len(samples)
def run(job):
    src,engine=job
    key=src.stem+'-'+engine
    p=out/(key+'.epub')
    cmd=[str(go)] if engine=='go' else ['node','docx-js/packages/sdk/bin/docx-js.mjs']
    with (out/(key+'.log')).open('wb') as log:
        sp.run(cmd+flags+[str(src),'-o',str(p)],stdout=log,stderr=sp.STDOUT,check=True,timeout=360)
    report=out/(key+'.json')
    with (out/(key+'.txt')).open('wb') as log:
        r=sp.run(['java','-XX:ActiveProcessorCount=2','-jar',str(jar),str(p),'--json',str(report)],stdout=log,stderr=sp.STDOUT,timeout=120)
    messages=json.loads(report.read_text())['messages']
    counts=collections.Counter(m['severity']+':'+m['ID'] for m in messages for _ in (m.get('locations') or [None]))
    print(key,r.returncode,dict(counts),flush=True)
    return dict(sample=src.stem,engine=engine,inputSha256=sha(src),epubSha256=sha(p),exit=r.returncode,counts=counts)
with cf.ThreadPoolExecutor(max_workers=4) as pool:
    rows=list(pool.map(run,[(f,k) for f in samples for k in ('js','go')]))
(out/'summary.json').write_text(json.dumps(dict(wasm=wasm,go=sha(go),jar=sha(jar),results=rows),ensure_ascii=False,indent=2)+'\n')
sys.exit(int(any(r['exit'] for r in rows)))
