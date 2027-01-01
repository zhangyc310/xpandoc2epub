"""Compare each engine to source, using unique literal anchors, never engine majority."""
import csv
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from urllib.parse import urljoin
from word import read
from properties import props, observed

out=Path(sys.argv[1]).resolve()
work=out/'audit'
work.mkdir(exist_ok=True)
sources=[Path(p) for p in sys.argv[2:]]
if not sources or len({p.stem for p in sources})!=len(sources): raise ValueError('need unique input stems')
engines=('js','go')
spine={}
def unpack(key):
    folder=work/key
    with ZipFile(out/(key+'.epub')) as z:
        root=ET.fromstring(z.read('META-INF/container.xml')).find('.//{*}rootfile').get('full-path')
        pkg=ET.fromstring(z.read(root))
        items={i.get('id'):i.get('href') for i in pkg.findall('.//{*}item')}
        for name in z.namelist():
            if name.endswith(('.css','.xhtml','.ttf','.otf','.woff','.woff2','.png','.jpeg','.jpg','.svg')):
                z.extract(name,folder)
        files=[(folder/Path(root).parent/unquote(items[i.get('idref')])).resolve()
               for i in pkg.findall('.//{*}itemref')]
        if not all(p.is_relative_to(folder) and p.is_file() for p in files): raise ValueError(key)
        return list(map(str,files))

for src in sources:
    for engine in engines:
        key=src.stem+'-'+engine
        spine[key]=unpack(key)
(work/'spine.json').write_text(json.dumps(spine))
subprocess.run(['node',Path(__file__).with_name('capture.cjs'),work],check=True)

def canon(s):
    return re.sub(r'\s+','',s)

def index(rows):
    text,owners=[],[]
    for r in rows:
        s=canon(r['text'])
        text.append(s)
        owners.extend([r]*len(s))
    return ''.join(text),owners

def table_info(key):
    tables=[]
    for file in spine[key]:
        for table in ET.parse(file).findall('.//{*}table'):
            rows=[]
            for section in table:
                if section.tag.split('}')[-1] in ('thead','tbody','tfoot'):
                    rows.extend(section.findall('{*}tr'))
                elif section.tag.endswith('}tr'):rows.append(section)
            tables.append([[('th' if c.tag.endswith('}th') else 'td',int(c.get('colspan','1')),int(c.get('rowspan','1')))
                           for c in row if c.tag.endswith(('}td','}th'))] for row in rows])
    return tables

def source_grid(table):
    rows=[]
    active={}
    for row in table:
        col=row['gridBefore']
        cells=[[1,1] for _ in range(col)]
        for c in row['cells']:
            if c['merge']=='continue' and col in active:active[col][1]+=1
            else:
                cell=[c['span'],1]
                cells.append(cell)
                active.pop(col,None)
                if c['merge']=='restart':active[col]=cell
            col+=c['span']
        cells.extend([[1,1] for _ in range(row['gridAfter'])])
        rows.append(cells)
    return rows

def note_targets(key):
    chapters={f:ET.parse(f) for f in spine[key]}
    ids={f+'#'+el.get('id'):el for f,d in chapters.items() for el in d.iter() if el.get('id')}
    targets=[]
    for f,d in chapters.items():
        for ref in d.findall('.//{*}a'):
            if ref.get('role')!='doc-noteref':continue
            target=unquote(urljoin(f,ref.get('href')))
            note=ids.get(target)
            backs=[] if note is None else [b for b in note.findall('.//{*}a')
                if unquote(urljoin(target,b.get('href')))==f+'#'+str(ref.get('id'))]
            targets.append(canon(''.join(note.itertext())) if len(backs)==1 else '')
    return targets

records=[]
secondary={}
def add(where,k,expected,pair):
    vals=[str(x) for x in pair]
    status=['?' if x=='ambiguous' else '=' if x==str(expected) else '!' for x in vals]
    prop={'visibility':'vanish','heading':'outlineLvl'}.get(k,k)
    trace=lookup.get(where,{}).get('trace',{}).get(prop,[])
    records.append([src.stem,where,k,expected,*vals,' > '.join(f'{t[0]}={t[1]}' + (f' ({t[2]})' if len(t)>2 else '') for t in trace),*status])

for src in sources:
    doc=read(src)
    (work/(src.stem+'.word.json')).write_text(json.dumps(doc,ensure_ascii=False,indent=1))
    runs=doc['runs']
    lookup={r['id']:r for r in runs}
    original=index(runs)[0]
    keys=[src.stem+'-'+e for e in engines]
    snapshots=[json.loads((work/(k+'.json')).read_text()) for k in keys]
    rendered=[index(s) for s in snapshots]
    crops=[[r['crop'] for r in s if 'crop' in r] for s in snapshots]
    for i,c in enumerate(d['crop'] for d in doc['drawings'] if d['crop'] and any(d['crop'].values())):
        add(f'crop{i+1}','cropLTRB',list(c.values()),[a[i] if i<len(a) else 'absent' for a in crops])
    offset=0
    for run in runs:
        token=canon(run['text'])
        start=offset
        offset+=len(token)
        positions=[]
        unique=len(token)>=3 and original.find(token)==original.rfind(token)
        for text,_ in rendered:
            pos=None
            if token and unique and text.find(token)==text.rfind(token):
                pos=text.find(token)
            elif token:
                # Repeated words must agree with an unambiguous context on both sides.
                for width in (6,14,30):
                    left=max(0,start-width)
                    window=original[left:offset+width]
                    if len(window)<5 or original.find(window)!=original.rfind(window):continue
                    idx=text.find(window)
                    if idx>=0 and idx==text.rfind(window):
                        pos=idx+start-left
                        break
            positions.append(pos)
        if any(i is None for i in positions):
            add(run['id'],'alignment','unique',['ambiguous' if i is None else 'unique' for i in positions])
            continue
        for k,v in props(run,doc):
            if k=='sz' and all(i>=0 and all(o['fixed'] for o in owners[i:i+len(token)])
                               for i,(_,owners) in zip(positions,rendered)):
                v=float(run['effective']['sz'])
            pair=[]
            for i,(_,owners) in zip(positions,rendered):
                if i<0 and k!='visibility':pair.append('ambiguous')
                else:pair.append(observed(k,owners[i:i+len(token)] if i>=0 else [],v))
            add(run['id'],k,v,pair)
            if '!' in records[-1][-2:]:
                secondary['/'.join([src.stem,run['id'],k])]=[
                    [o for n,o in enumerate(owners[i:i+len(token)]) if n==0 or o is not owners[i+n-1]] if i>=0 else []
                    for i,(_,owners) in zip(positions,rendered)]
    for name,value in doc['formStates']:
        if value: add(name,'formState',True,[canon(value) in text for text,_ in rendered])
    if doc['notes']:
        targets=[note_targets(k) for k in keys]
        add('body','noteCount',len(doc['notes']),map(len,targets))
        for i,(key,value) in enumerate(doc['notes']):
            if value:add(key,'noteBody',True,[i<len(a) and canon(value) in a[i] for a in targets])
    tables=[table_info(k) for k in keys]
    fills=[[r['fills'] for r in s if 'fills' in r] for s in snapshots]
    add('body','tableCount',len(doc['tables']),map(len,tables))
    for i,t in enumerate(doc['tables']):
        add(f't{i+1}','rowCount',len(t),[len(a[i]) if i<len(a) else -1 for a in tables])
        for j,row in enumerate(source_grid(t)):
            cells=[a[i][j] if i<len(a) and j<len(a[i]) else [] for a in tables]
            add(f't{i+1}/r{j+1}','spans',row,[[[x,y] for tag,x,y in cs] for cs in cells])
            if src.stem.startswith('C03-'):
                for c,cell in enumerate(t[j]['cells']):
                    fill=cell['effective'].get('shd',{}).get('fill','')
                    if re.fullmatch('[a-fA-F0-9]{6}',fill):
                        add(f't{i+1}/r{j+1}/c{c+1}','shd',fill.upper(),[book[i][j][c] for book in fills])
            if t[j]['header']:
                add(f't{i+1}/r{j+1}','explicitHeader',len(row),[sum(tag=='th' for tag,x,y in cs) for cs in cells])

(work/'secondary.json').write_text(json.dumps(secondary,ensure_ascii=False,indent=1))
with (work/'comparison.csv').open('w') as f:
    writer=csv.writer(f,lineterminator='\n')
    writer.writerow(['doc','source','property','word','js','go','wordTrace','jsMatch','goMatch'])
    writer.writerows(records)
for k in sorted(set(r[2] for r in records)):
    print(k,dict(Counter(''.join(r[-2:]) for r in records if r[2]==k)))
# These probes contain nested section headings. Check the resulting body runs too.
for r in records:
    if r[0].startswith(('C03-','C04-','C10-')) and r[2]=='sz' and '!' in r[-2:]:
        print('SIZE REGRESSION',r)
        sys.exit(1)
if any(s.stem.startswith('C03-') for s in sources):
    expected={'p3/r1','p4/r1','p5/r7','p8/r1'}
    matched={r[1] for r in records if r[0].startswith('C03-') and r[2]=='sz' and r[-2:]==['=','=']}
    if expected-matched:raise SystemExit('Missing C03 anchors: '+str(expected-matched))
for prefix,anchors in [('C03-',{'p12/r1','p16/r1'}),('C01-',{'p9/r1'})]:
    if any(s.stem.startswith(prefix) for s in sources):
        matches={r[1] for r in records if r[0].startswith(prefix) and r[2]=='jc'
                 and r[3]=='justify' and r[-2:]==['=','=']}
        if anchors-matches:raise SystemExit('Missing justified paragraphs: '+str(anchors-matches))
for prefix,anchor,alignment in [('C03-','p26/r1','center'),('C07-','p6/r1','justify')]:
    if any(s.stem.startswith(prefix) for s in sources):
        if not any(r[0].startswith(prefix) and r[1]==anchor and r[2]=='jc' and r[3]==alignment
                   and r[-2:]==['=','='] for r in records):
            raise SystemExit('Missing table alignment: '+prefix+anchor)
for prefix,anchors,align in [('C02-',{'p12/r1','p14/r1'},'distribute'),
                             ('C08-',{'p18/r1','p47/r1','p94/r1','p96/r1'},'center')]:
    if any(s.stem.startswith(prefix) for s in sources):
        matched={r[1] for r in records if r[0].startswith(prefix) and r[2]=='jc'
                 and r[3]==align and r[-2:]==['=','=']}
        if anchors-matched:raise SystemExit('Alignment capture regression: '+str(anchors-matched))
for prefix,anchors in {'C03-':['p19/r4','p21/r6','p22/r8','p72/r6','p74/r6'],
        'C10-':['p65/r1','p66/r1','p67/r1','p105/r1','p106/r1'],
        'C12-':['p9/r2','p9/r4','p41/r8'],'C15-':['p4/r3','p12/r1','p13/r1'],'C17-':['p52/r1']}.items():
    if any(s.stem.startswith(prefix) for s in sources):
        matched={r[1] for r in records if r[0].startswith(prefix) and r[2]=='eastAsia' and r[-2:]==['=','=']}
        if set(anchors)-matched:raise SystemExit('CJK font regression: '+str(set(anchors)-matched))
fail=[r for r in records if (r[0]=='Cascade' or r[2] in ('cropLTRB','noteBody','noteCount','formState','explicitHeader','spans','tableCount','rowCount')) and r[-2:]!=['=','=']]
for r in fail:print('REGRESSION',r)
if fail:sys.exit(1)

for prefix,anchors,prop in [('C03-',(26,42,47),'b'),('C08-',(47,48,49,50,52,53,65,67,92,94,96,102,103,104),'eastAsia')]:
    if any(s.stem.startswith(prefix) for s in sources):
        for n in anchors:
            if not any(r[0].startswith(prefix) and r[1]==f'p{n}/r1' and r[2]==prop and r[-2:]==['=','='] for r in records):
                raise SystemExit(f'Missing {prefix} p{n}/r1 {prop}')
