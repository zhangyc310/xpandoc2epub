"""Gate the controlled corpus on full streams and locations, not just gap counts."""
import csv,json,sys
from pathlib import Path
from hashlib import sha256
from collections import Counter
from zipfile import ZipFile
from integrity import publication,clean

def verify(out):
    lock=Path(__file__).resolve().parents[1]/'math/mtef/reviewed.csv'
    records=[];reports=[];summary=[]
    for group,total in [('final',44),('batch',218),('privacy',2)]:
        folder=out/group
        def rows(file):
            with (folder/'integrity'/(file+'.csv')).open() as f:return list(csv.DictReader(f))
        books=rows('summary')
        assert len(books)==total
        gaps=rows('gaps')
        spaces=rows('spaces')
        stories=rows('stories')
        priv=rows('privacy')
        symbols=rows('symbols')
        assert all(x['occurrences']=='1' for x in stories if ':' in x['story'])
        assert all(x['status']!='special-change' for x in spaces)
        assert all(x['status']!='residual' for x in priv)
        for item in books:
            name=item['book']
            path=folder/(name+'.epub')
            pages,_,_=publication(path)
            body=clean(''.join(t for _,t in pages))
            if name.startswith('REG-15-'):
                assert 'HeaderSecret' not in body and body.count('BodyVisibleReg15')==1
            if name.startswith('C12-'):
                assert body.count('丙段：这是被移动的段落。')==1
            if name.startswith('C02-'):
                with ZipFile(path) as z:
                    s=''.join(z.read(f).decode() for f,_ in pages)
                    assert s.count('docx-tab-leader-row')==4 and s.count('docx-tab-decimal')+s.count('docx-tab-dec-row')==5
            if group=='privacy':
                assert not gaps and not json.loads((folder/(name+'.json')).read_text())['messages']
            selected=[row for row in gaps+spaces+stories+priv+symbols if row['book']==name]
            digest=sha256(json.dumps(selected,sort_keys=True).encode()).hexdigest()
            records.append([name,sha256(body.encode()).hexdigest(),digest])
            reports.append([name,sha256(path.read_bytes()).hexdigest(),item['source'],item['output'],item['members'],item['gaps']])
        summary.append([group,len(books),sum(int(r['members']) for r in books),len(gaps),
                        Counter(x['status'] for x in spaces),Counter(x['status'] for x in priv),len(stories)])
    for name,header,values in [('reviewed','book bodySha256 reviewSha256',records),('integrity-books','book epubSha256 source output members gaps',reports)]:
        with (out/(name+'.csv')).open('w') as f:
            csv.writer(f,lineterminator='\n').writerows([header.split(),*values])
    print(json.dumps(summary))
    if not lock.exists() or lock.read_bytes()!=(out/'reviewed.csv').read_bytes():
        raise SystemExit('Full-text baseline changed. Inspect generated reviewed.csv and integrity reports.')
if __name__=='__main__':verify(Path(sys.argv[1]))
