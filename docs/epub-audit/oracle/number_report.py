"""Join actual spine markers to independent Word items in reading order."""
import csv,sys,re
from pathlib import Path
from xml.etree import ElementTree as ET
from urllib.parse import urljoin,unquote
from collections import defaultdict,Counter
from numbering import inventory
from integrity import publication,clean,visible

def extract(epub):
    pages,parts,_=publication(epub)
    sequence=0
    for file,_ in pages:
        body=ET.fromstring(parts[file][0]).find('{*}body')
        parent={c:n for n in body.iter() for c in n}
        def tag(n):return n.tag.split('}')[-1]
        def ancestors(n):
            while n in parent:
                n=parent[n]
                yield n
        item_ids={}
        for node in body.iter():
            name=tag(node)
            heading=int(name[1]) if re.fullmatch('h[1-6]',name) else 0
            if name!='p' and not heading:continue
            markers=[e for e in node.iter() if set(e.get('class','').split()) & {'docx-list-marker','docx-list-pic-bullet'}]
            text=clean(visible(node))
            if not markers and (not heading or not re.match(r'(第\d+章|\d)',text)):continue
            lists=[e for e in ancestors(node) if tag(e) in ('ol','ul')]
            if markers:
                mark=clean(visible(markers[0]))
                image=next((e for e in markers[0].iter() if tag(e)=='img'),None)
                if image is not None:
                    target=unquote(urljoin(file,image.get('src')))
                    mark='[img]' if target in parts and parts[target][0] else '[missing]'
            else:mark=re.match(r'(第\d+章|\d+(?:\.\d+)*)',text)[0]
            sequence+=1
            items=[e for e in ancestors(node) if tag(e)=='li']
            if items:item_ids[items[0]]=sequence
            parent_index=item_ids.get(items[1],-1) if len(items)>1 else 0
            ordinal=None
            if lists and tag(lists[0])=='ol':
                li=next(e for e in ancestors(node) if tag(e)=='li')
                ordinal=int(lists[0].get('start','1'))+list(lists[0]).index(li)
            yield dict(parentOut=parent_index,file=file,headingOut=heading,depth=len(lists),ordinal=ordinal,
                       observed=mark,body=text if mark=='[img]' else text.removeprefix(mark),
                       copies=len(markers) if markers else 1)

def compare(src,epub,gaps=()):
    expected=list(inventory(src))
    actual=list(extract(epub))
    if len(expected)!=len(actual):raise ValueError((epub,len(expected),len(actual),actual[:1]))
    intervals=iter(gaps)
    stack={}
    for seq,(w,e) in enumerate(zip(expected,actual),1):
        flags=[]
        stack={k:v for k,v in stack.items() if k<w['level']}
        wanted=stack.get(w['level']-1,0) if not w['heading'] else 0
        if not w['heading']:stack[w['level']]=seq
        if wanted!=e['parentOut']:flags.append('parent')
        if w['expected']!=e['observed']:flags.append('marker')
        if e['copies']!=1:flags.append('duplicate')
        if w['text']!=e['body']:flags.append('text-position')
        if w['heading']!=e['headingOut']:flags.append('heading')
        if e['depth']!=(0 if w['heading'] else w['level']+1):flags.append('depth')
        if e['ordinal'] is not None and w['fmt']!='bullet' and w['value']!=e['ordinal']:flags.append('ordinal')
        gap=next(intervals) if gaps and w['expected']!='[img]' else {}
        if gap and gap['file']!=e['file']:flags.append('chapter')
        yield dict(book=epub.stem,gap=gap.get('id',''),category=gap.get('class','image' if gaps else 'probe'),
                   parent=wanted,fragment=gap.get('output',''),**w,**e,status=','.join(flags) or 'ok')
    assert next(intervals,None) is None

def save(path,rows):
    with path.open('w') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    print(len(rows),Counter(r['status'] for r in rows))

def report(root,out):
    gaps=defaultdict(list)
    with (Path(__file__).resolve().parents[1]/'grid/current.csv').open() as f:
        for r in csv.DictReader(f):
            if 'number' in r['class']:gaps[r['book']].append(r)
    rows=[]
    for folder,paths in [('final',sorted(Path('probe').glob('C??-*.docx'))+[root/'Cascade.docx',*Path('sites-docx/tests/fixtures/legacy-math').glob('*.docx')],),
                         ('batch',sorted(Path('tests/fixtures').glob('*/*.docx'))),('privacy',[root/'Integrity.docx'])]:
        for src in paths:
            base=(src.parent.name+'-' if folder=='batch' else '')+src.stem
            for engine in ['js','go']:
                key=base+'-'+engine
                epub=root/folder/(key+'.epub')
                if not list(inventory(src)):
                    assert not any(r['depth'] for r in extract(epub)),key
                    continue
                rows.extend(compare(src,epub,gaps.pop(key)))
    save(out,rows)
    assert not gaps and len(rows)==148 and sum(r['category']=='number' for r in rows)==142
    assert all(r['status']=='ok' for r in rows)
if __name__=='__main__':report(*map(Path,sys.argv[1:]))
