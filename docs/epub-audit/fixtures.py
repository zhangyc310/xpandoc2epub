"""Run from xpandoc root. Use the installed pinned JAR and the JDK compiler."""
import concurrent.futures as cf
from pathlib import Path
import os,sys,subprocess as sp,json,hashlib
out=Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True, parents=True)
jar=Path(os.environ.get('EPUBCHECK_JAR',Path.home()/'.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar'))
assert hashlib.sha256(jar.read_bytes()).hexdigest()=='f7f96617c929371821609b88c8484d6dc9f24fe916499863c46094c5fb778a65'
sp.run(['javac','-cp',jar,'-d',out,'docs/epub-audit/Batch.java'],check=True)
def convert(job):
    src,engine=job
    key=src.parent.name+'-'+src.stem+'-'+engine
    dst=out/(key+'.epub')
    cmd=['docs/go-wazero/standalone/xpandoc'] if engine=='go' else ['node','docx-js/packages/sdk/bin/docx-js.mjs']
    with (out/(key+'.log')).open('wb') as log:
        r=sp.run(cmd+[src,'-o',dst],stdout=log,stderr=sp.STDOUT,timeout=240)
    if r.returncode:
        print('CONVERSION',key,r.returncode,flush=True)
        return None
    return dst
samples=sorted(Path('tests/fixtures').glob('*/*.docx'))
with cf.ThreadPoolExecutor(max_workers=4) as pool:
    files=[p for p in pool.map(convert,[(s,k) for s in samples for k in ('js','go')]) if p]
r=sp.run(['java','-cp',os.pathsep.join(map(str,[jar,out])),'Batch',*files])
sys.exit(r.returncode or int(len(files)!=2*len(samples)))
