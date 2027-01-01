"""Recheck all formula-bearing books from the focused check.py run."""
from math_audit import LEGACY,audit,write,Path,ZipFile,ET,W,sha256,json,sys,Counter
from mtef import Reader

def classify(r):
    with ZipFile(LEGACY/(r['book']+'.docx')) as z:
        xml=ET.fromstring(z.read(r['source']))
        part=xml if r['story']=='body' else next(e for e in xml if e.get(W+'id')==r['story'].split(':')[1])
        p=list(part.iter(W+'p'))[r['p']-1]
        mixed=any((t.text or '').strip() for t in p.iter(W+'t'))
        if r['target'].endswith('.bin'):
            src=Reader(z.read(r['target']))
            flag={None:'v3-unspecified',True:'v5-inline',False:'v5-block'}[src.inline]
        else:flag='WMF-preview-carrier'
    return dict(book=r['book'],story=r['story'],paragraph=r['p'],index=r['index'],target=r['target'],
                context='mixed' if mixed else 'isolated',flag=flag,js=r['js_display'],go=r['go_display'],
                verdict='复查断行' if mixed else '独段，JS 保留内部行内标志，Go 按段呈现' if flag=='v5-inline' else '独段，容器策略差异')

def report(folder,out,baseline=False):
    out.mkdir(exist_ok=True,parents=True)
    summary=json.loads((folder/'summary.json').read_text())
    paths={p.stem:p for p in [*LEGACY.glob('*.docx'),*Path('probe').glob('C13*.docx'),
        *Path('tests/fixtures').glob('*/*.docx'),folder.parent/'Math.docx',folder.parent/'Complex.docx']}
    rows=[]
    for name in sorted({item['sample'] for item in summary['results']}):
        src=paths[name]
        files=[]
        for engine in ('js','go'):
            file=folder/(name+'-'+engine+'.epub')
            item=next(x for x in summary['results'] if x['sample']==name and x['engine']==engine)
            assert item['exit']==0 and not item['counts']
            assert item['inputSha256']==sha256(src.read_bytes()).hexdigest()
            assert item['epubSha256']==sha256(file.read_bytes()).hexdigest()
            files.append(file)
        rows.extend(audit(src,files))
    write(out/('before.csv' if baseline else 'after.csv'),rows)
    if baseline:return
    assert len(rows)==141 and all(r['verdict']=='ok' for r in rows)
    public=[r for r in rows if r['book']=='public-samples']
    assert len(public)==37
    write(out/'public.csv',public)
    diff=[classify(r) for r in rows if r['js_display']!=r['go_display']]
    with (out/'display.csv').open('w') as f:
        import csv
        w=csv.DictWriter(f,fieldnames=list(diff[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(diff)
    print(Counter((r['context'],r['flag']) for r in diff))
    assert len(diff)==51 and all(r['context']=='isolated' for r in diff)
if __name__=='__main__':report(Path(sys.argv[1]),Path(sys.argv[2]),len(sys.argv)>3)
