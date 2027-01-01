"""Supplement the historical literal comparator. Keep its rows for reproducibility."""
import csv,json,sys
from collections import Counter,defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET
from urllib.parse import unquote,urljoin
from locate import Book,source,norm,check_order
from properties import props,observed

root=Path(sys.argv[1]).resolve()
baseline=Path(__file__).resolve().parents[1]/'inheritance/comparison.csv'
spine=json.loads((root/'spine.json').read_text())
pending=defaultdict(list)
with baseline.open() as f:
    for r in csv.DictReader(f):
        if '?' in (r['jsMatch'],r['goMatch']):pending[r['doc']].append((r['source'],r['property']))
def projected(files):
    # Compare the w:t layer only. Structured inserts are checked separately.
    def content(el):
        if (el.get('role')=='doc-noteref' or el.tag.endswith('}math') or set(el.get('class','').split()) &
            {'docx-eq-stack','docx-textbox','docx-tab-leader','xp-note-ref'}):
            return ''
        return (el.text or '')+''.join(content(child)+(child.tail or '') for child in el)
    return norm(''.join(content(ET.parse(f).find('.//{*}body')) for f in files))

ledger=[];values=[];errors=[];counts=[]
for name,items in pending.items():
    doc=json.loads((root/(name+'.word.json')).read_text())
    runs={r['id']:r for r in doc['runs']}
    order,meta=source('probe/'+name+'.docx',doc['runs'])
    pair=[]
    for engine in ('js','go'):
        key=name+'-'+engine
        b=Book(json.loads((root/(key+'.json')).read_text()),order,meta)
        if name.startswith('C08-'):b.objects(meta)
        if name.startswith('C14-'):
            # Choice and Fallback describe one textbox.
            for k in order:
                if meta[k]['fallback'] and k in dict(items):
                    v=meta[k]['token']
                    twin,=[x for x in order if not meta[x]['fallback'] and meta[x]['box'] and meta[x]['token']==v]
                    j,=b.blocks[v]
                    assert b.text.count(v)==1
                    for x in (twin,k):b.at[x]=(b.offset[j],b.offset[j+len(v)-1]+1,'fallback' if x==k else 'choice')
        if name.startswith('C10-'):
            b.fields(meta)
            targets=Counter(str(Path(f))+'#'+el.get('id') for f in spine[key] for el in ET.parse(f).iter() if el.get('id'))
            for k,(i,j,method) in b.at.items():
                if method!='page-link':continue
                links={(node['file'],node['href']) for node in b.nodes[i:j] if node.get('href')}
                assert len(links)==(2 if k=='p130/r6' else 1)
                for file,href in links:
                    path,=[f for f in spine[key] if Path(f).name==file]
                    assert targets[unquote(urljoin(path,href))]==1,(k,file,href)
        # A footnote marker can interrupt an otherwise exact paragraph.
        for k in order:
            if k in b.at or not meta[k]['token']:continue
            ids=b.paras[meta[k]['p']]
            if ids[0] not in b.at:continue
            anchor=b.nodes[b.at[ids[0]][0]]
            v=meta[k]['token']
            pos=[i for i in range(len(b.raw)) if b.raw.startswith(v,i) and
                 (b.nodes[i]['file'],b.nodes[i]['block'])==(anchor['file'],anchor['block'])]
            if len(pos)==1:b.at[k]=(pos[0],pos[0]+len(v),'same-block')
        if name.startswith('C17-'):
            line=json.loads((root/(key+'-line.json')).read_text())
            assert line['text']=='\xa0'*6 and line['underlined'] and line['width']>0 and 0<=line['left']<line['right']<=390
        check_order(b,[k for k,_ in items],meta)
        plain=projected(spine[key])
        original=''.join(meta[k]['token'] for k in order)
        for p in sorted({meta[k]['p'] for k,_ in items}):
            ids=b.paras[p]
            v=''.join(meta[k]['token'] for k in ids)
            if not v:continue
            expected,actual=original.count(v),b.text.count(v)
            reason='exact-count'
            if expected!=actual:
                if name.startswith('C10-') and (4<=p<=9 or 130<=p<=136):reason='page-link'
                elif name.startswith('C11-'):reason='note-marker'
                elif name.startswith('C13-'):reason='math'
                elif name.startswith('C14-') and p in (30,31):reason='alternate'
                elif name.startswith('C14-') and p in (19,20,21,24):reason='combined-text'
                elif name.startswith('C08-') and p==26:reason='anchor'
                elif name.startswith('C02-') and p in (62,63,64):reason='tab-leader'
                elif name.startswith('C15-') and p==24 and '复选框型窗体域（选中）：☒（未选）：☐' in b.text:reason='checkbox'
                else:reason='review'
            if reason in ('note-marker','math','anchor','tab-leader','combined-text'):
                compare=plain
                if reason=='combined-text' and p!=24:
                    opening,closing={19:'()',20:'[]',21:'{}'}[p]
                    compare=compare.replace(opening,'').replace(closing,'')
                assert compare.count(v)==expected,(name,p,reason,expected,compare.count(v))
            assert reason!='review',(name,p,v[:30])
            counts.append([name,engine,p,v[:30],expected,actual,reason])
        pair.append(b)
    for k,prop in items:
        r=runs[k];token=meta[k]['token']
        locations=[b.location(k) for b in pair]
        if not all(locations):errors.append((name,k,'missing'))
        methods=[loc.split(':')[-1] for loc in locations]
        mode='text'
        if 'page-link' in methods:mode='page-link'
        elif 'fallback' in methods:mode='fallback'
        elif not token:mode='space'
        elif meta[k]['rt']:mode='ruby'
        elif meta[k]['box']:mode='drawing'
        detail=[]
        for b in pair:
            if k not in b.at:continue
            i,j,method=b.at[k]
            text=b.raw[i:j]
            if mode=='page-link':
                detail.append('|'.join(dict.fromkeys(x['href'] for x in b.nodes[i:j] if x.get('href'))))
                continue
            if norm(text)!=token or not text:errors.append((name,k,'text'))
            if mode=='space':detail.append(str(len(text)))
            if mode=='ruby' and not all(x['ruby'] for x in b.nodes[i:j]):errors.append((name,k,'ruby'))
        ledger.append([name,k,prop,r['text'],mode,*locations,' / '.join(detail)])
        if mode in ('page-link','fallback') or not all(locations):continue
        samples=[b.nodes[slice(*b.at[k][:2])] for b in pair]
        for attr,expected in props(r,doc):
            if mode=='space' and attr!='visibility':continue
            if attr=='sz' and all(x['fixed'] for sample in samples for x in sample):expected=r['effective']['sz']
            obs=[str(observed(attr,sample,expected)) for sample in samples]
            review=''
            if attr=='sz' and any(x!=str(expected) for x in obs):
                zoom=[x['zoomPt'] for sample in samples for x in sample]
                factor=.5 if all(x['stack'] for sample in samples for x in sample) else 1
                assert all(abs(x-factor*expected)<.05 for x in zoom),(k,zoom)
                review='zoom='+str(round(zoom[0],4))
            if attr=='visibility' and 'False' in obs:
                assert mode=='space' and (name[:3],k) in {
                    ('C08','p46/r6'),('C08','p51/r5'),('C08','p58/r4'),('C08','p59/r4'),
                    ('C08','p79/r3'),('C08','p109/r6'),('C10','p123/r20')}
                review='linked-box' if k=='p79/r3' else 'wrap'
            origin={'visibility':'vanish','heading':'outlineLvl'}.get(attr,attr)
            trace=' > '.join(f'{step[0]}={step[1]}' for step in r['trace'].get(origin,[]))
            values.append([name,k,attr,expected,*obs,trace,*['=' if x==str(expected) else '!' for x in obs],review])
for file,header,rows in [('ledger592','doc source property text mode js go details',ledger),
                         ('located-properties','doc source property word js go trace jsMatch goMatch review',values),
                         ('counts','doc engine paragraph prefix sourceCount outputCount reason',counts)]:
    with (root/(file+'.csv')).open('w') as f:
        csv.writer(f,lineterminator='\n').writerows([header.split(),*rows])
print(len(ledger),Counter(x[4] for x in ledger),len(values),Counter(x[2] for x in values if '!' in x[-3:-1]))
assert len(ledger)==len(set(tuple(x[:3]) for x in ledger))==592
assert not errors,errors[:10]

# Keep the historical literal run table intact. The expanded table uses separate
# structure rows for paper pages and duplicate XML representations.
with (root/'comparison.csv').open() as f:
    raw=list(csv.reader(f))
keys={tuple(r[:3]) for r in ledger}
assert {tuple(r[:3]) for r in raw[1:] if '?' in r[-2:]}==keys
expanded=[x for x in raw if tuple(x[:3]) not in keys]
for name,k,attr,word,js,go,trace,jm,gm,note in values:
    expanded.append([name,k,attr,word,js,go,trace,jm,gm])
for name,k,attr,text,mode,js,go,detail in ledger:
    if mode in ('page-link','fallback'):
        expanded.append([name,k,attr,text,js,go,detail or mode,mode,mode])
with (root/'expanded.csv').open('w') as f:
    csv.writer(f,lineterminator='\n').writerows(expanded)
assert all('!' not in x[-3:-1] or x[-1] for x in values)
print('expanded',len(expanded)-1,Counter(tuple(r[-2:]) for r in expanded[1:]))
