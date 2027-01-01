"""Compare the two current reports and the retained pre-fix baseline."""
import collections, csv, difflib, hashlib, json, re, sys, zipfile
from pathlib import Path
import xml.etree.ElementTree as ET

base = Path(sys.argv[1])
out = Path(__file__).parent
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
def check(folder, stem, batch):
    p = base/folder/(stem+'.epub')
    if not p.exists():
        assert p.with_suffix('.log').exists()
        return 'conversion failed'
    report = json.loads((Path(str(p)+'.json') if batch else p.with_suffix('.json')).read_text())
    return ','.join(m['ID']+'*'+str(len(m.get('locations') or [None])) for m in report['messages']) or 'OK'

with (out/'checks.csv').open('w') as f:
    table=csv.writer(f,lineterminator='\n')
    table.writerow(['source','sha256','engine','before','after','epubSha256'])
    for folder,pattern in [('before','probe/C*.docx'),('math','sites-docx/tests/fixtures/legacy-math/*.docx'),('fixtures','tests/fixtures/*/*.docx')]:
        batch=folder=='fixtures'
        final='final-fixtures' if batch else 'final'
        for p in sorted(Path().glob(pattern)):
            for engine in ['js','go']:
                key=(p.parent.name+'-' if batch else '')+p.stem+'-'+engine
                table.writerow([p,sha(p),engine,check(folder,key,batch),check(final,key,batch),sha(base/final/(key+'.epub'))])

data=json.loads((base/'render/styles.json').read_text())
def flatten(rows):
    chars,owners=[],[]
    for r in rows:
        for c in re.sub(r'\s','',r['text']):
            chars.append(c)
            owners.append(r)
    return ''.join(chars),owners

def struct(rows):
    counts=collections.Counter(r['tag'] for r in rows)
    return ' '.join(f'{k}×{counts[k]}' for k in 'table th td img svg math ruby rt a ol ul li sup sub'.split() if counts[k]) or '—'

w='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
props=collections.Counter()
examples={}
details=[]
with (out/'sections.md').open('w') as f:
    print('# Word 子项与正文对照\n\n字符列为 JS / Go / 顺序匹配数。结构列只列选定标签。属性列为有差异的计算属性数。[方法与边界](README.md)\n\n|原稿|字符|JS|Go|属性|\n|---|---|---|---|---|',file=f)
    for src in sorted(Path('probe').glob('C*.docx')):
        doc=ET.fromstring(zipfile.ZipFile(src).read('word/document.xml'))
        for p in doc.iter(w+'p'):
            name=''.join(e.text or '' for e in p.iter(w+'t')).strip()
            if not re.match('^C[0-9]{2}-[0-9]{2}',name):continue
            id=name[:6]
            js,go=([r for r in data[id[:3]+k] if r['section']==id] for k in ['js','go'])
            a,x=flatten(js)
            b,y=flatten(go)
            same=0
            diffs=collections.Counter()
            for i,j,n in difflib.SequenceMatcher(None,a,b,autojunk=False).get_matching_blocks():
                same+=n
                for l,r in zip(x[i:i+n],y[j:j+n]):
                    for k,v in l['style'].items():
                        other=r['style'][k]
                        if v!=other:
                            diffs[k]+=1
                            examples.setdefault((id,k),(l['text'][:18],v,other))
            for k,count in diffs.items():
                details.append([id,k,count,*examples[id,k]])
            props.update(diffs)
            print(f'|{name}|{len(a)}/{len(b)}/{same}|{struct(js)}|{struct(go)}|{len(diffs)}|',file=f)
with (out/'properties.csv').open('w') as f:
    csv.writer(f,lineterminator='\n').writerows([['item','property','differentCharacters','firstRun','js','go'],*details])
print(props)
