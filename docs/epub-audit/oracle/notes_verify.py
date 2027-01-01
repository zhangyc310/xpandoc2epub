"""Fail on missing browser cases, clipped ranges or a wrong destination."""
from pathlib import Path
import sys,json,re,hashlib
d=Path(sys.argv[1])
def read(name):return json.loads((d/name).read_text())
source=read('source.json')
graph=read('graph.json')
report=read('browser.json')
assert hashlib.sha256(Path('dist/pandoc.wasm').read_bytes()).hexdigest()==read('final/summary.json')['wasm']==read('final-preview/summary.json')['wasm']
assert hashlib.sha256(Path('docs/go-wazero/standalone/xpandoc').read_bytes()).hexdigest()==read('final/summary.json')['go']==read('final-preview/summary.json')['go']
for sample,src in source.items():
    for engine in ('js','go'):
        k='final-preview-'+sample+'-'+engine
        rows=next(v for f,v in graph.items() if f.startswith('final-preview/'+sample) and f.endswith('-'+engine+'.epub'))
        assert len(rows)==len(src['refs'])
        for enabled in [False,True]:
            clicks=[r for r in report['clicks'] if r['key']==k and r['enabled']==enabled]
            assert len(clicks)==len(rows),(k,len(clicks))
            for row,ref,click in zip(rows,src['refs'],clicks):
                assert row['ref'].endswith('#'+click['id']) and click['forward'] and click['back'] and not click.get('error'),click
                if enabled:
                    assert click['closed'] and not click['clipped'] and 'undefined' not in click['caption'],click
                    assert ref['body'][:10] in re.sub(r'\s+','',click['preview']),click
                else:assert not click['preview']
        files={r[field].split('#')[0] for r in rows for field in ('ref','target')}
        for f in files:
            layout=[r for r in report['layout'] if r['key']==k and r['f']==f]
            assert {(r['width'],r['scale']) for r in layout}=={(w,s) for w in [320,390,768] for s in [100,125,150,200]}
            for r in layout:assert r['count'] and r['left']>=-1 and r['right']<=r['width']+1 and not r['overlap'],r
print('Verified browser references, preview and return, layout matrix, engine hashes')
