from publication_graph import files,graph,mutations,digest,resolve,ET
from pathlib import Path
from PIL import Image
import json,sys,csv,collections,difflib
root=Path(sys.argv[1])
rows=[]
def save(p,data):p.write_text(json.dumps(data,ensure_ascii=False,indent=1)+'\n')
def book(d,name):return files(d/(name+'.epub'))
for d in [root/'before',root/'after']:
    shots=json.loads((d/'layout.json').read_text())['rows']
    assert len(shots)==96
    graphs={}
    faults={}
    save(d/'hashes.json',{p.name:digest(p.read_bytes()) for p in sorted(d.iterdir()) if p.suffix in ('.docx','.epub','.png')})
    for sample in ['海岸','override','empty']:
        source='海岸' if sample=='override' else sample
        src=files(d/(source+'.docx'))
        core=ET.fromstring(src[ET.fromstring(src['_rels/.rels']).findall('{*}Relationship')[1].get('Target')])
        meta={e.tag.split('}')[-1]:e.text.strip() for e in core if e.tag.startswith('{http://purl.org/dc/elements/1.1/}')}
        if sample=='override':meta.update(title='Override',creator='Sam',language='de')
        rel={e.get('Id'):e.get('Target') for e in ET.fromstring(src['word/_rels/document.xml.rels'])}
        doc=ET.fromstring(src['word/document.xml'])
        images=[digest(src[resolve('word/document.xml',rel[next(iter(e.attrib.values()))])]) for e in doc.iterfind('.//{*}blip')]
        lang=next(iter(doc.find('.//{*}lang').attrib.values()))
        cover=(d/'封面.png').read_bytes() if sample=='override' else None
        tests={}
        for engine in ['js','go']:
            key=sample+'-'+engine
            f=book(d,key)
            g=graphs[key]=graph(f,cover)
            chk=json.loads((d/(key+'.json')).read_text())
            assert chk['checker']['checkerVersion']=='5.3.0' and not chk['messages']
            if cover and d.name=='after':
                t=faults[key]=mutations(f,cover)
                assert not t['control'] and all(k in v for k,v in t.items() if k!='control')
            def record(k,expect,value,status,reason):
                tests.setdefault(k,[expect,[],[],reason])
                tests[k][1].append(str(value))
                tests[k][2].append(status if isinstance(status,str) else ('通过' if status else '失败'))
            m=g['metadata']
            for k,v in meta.items():
                actual=m.get(k,'')
                record('OPF/'+k,v or '空',actual or '无',actual==v if v else '源稿缺失','显式参数优先，其次 core.xml，空值记录回退')
            record('OPF/date',core.find('{*}created').text,m.get('date','无'),'未知','创建时间无法证明出版日')
            record('OPF/closure','container → spine → CSS/媒体',g['errors'],not g['errors'],'含 UID、MIME、碎片和私有标记')
            record('document/blip',','.join(i[:8] for i in images),','.join(i[:8] for i in g['images']) or '无',images==g['images'],'按关系解引用并比较完整 SHA-256 与顺序')
            body=ET.fromstring(f[next(n for n in g['spine'] if n.endswith('ch001.xhtml'))])
            actual=[e.get('lang') for e in body.iter() if e.text=='日本語']
            record('document/lang',lang,actual,actual==[lang],'日语片段直接语言')
            ss=[x for x in shots if x['book']==key]
            for iscover in [False,True]:
                sub=[x for x in ss if ('cover.xhtml' in x['file'])==iscover]
                if iscover and not cover:
                    record('cover','无封面参数','无','不适用','未指定外部封面')
                    continue
                good=0
                for x in sub:
                    colors=dict((c,n) for n,c in Image.open(d/x['shot']).convert('RGB').getcolors(1000000))
                    visible=colors.get((128,0,128),0)>100 if iscover else all(colors.get(c,0)>100 for c in [(255,0,0),(0,0,255)])
                    good+=int(visible and not x['bad'] and x.get('click',True))
                record('cover' if iscover else 'body','12',good,good==12,'色块可见、文字边界及正文 Retour 点击')
            record('EPUBCheck','5.3.0','0 messages',True,'逐本 JSON')
        for k,(expected,actual,status,reason) in tests.items():
            rows.append([d.name,sample,k,expected,*actual,'失败' if '失败' in status else status[0],reason,f'{d.name}/graphs.json | {d.name}/layout.json | {d.name}/{sample}-*.json'])
    save(d/'graphs.json',graphs)
    if faults:save(d/'mutations.json',faults)
    print(d.name,collections.Counter(row[6] for row in rows if row[0]==d.name))
with (root/'publication.csv').open('w',newline='') as fp:
    w=csv.writer(fp,lineterminator='\n')
    w.writerow(['阶段','样本','定位','原稿或参数依据','docx-js','Go','判定','原因','证据'])
    w.writerows(rows)
with (root/'changes.diff').open('w') as fp:
    for p in sorted((root/'after').glob('*.epub')):
        a,b=book(root/'before',p.stem),files(p)
        for n in sorted(set(a)|set(b)):
            if n.endswith(('.opf','.xhtml','.css','.ncx')):
                lines=[[line.rstrip()+'\n' for line in f.get(n,b'').decode().splitlines()] for f in (a,b)]
                fp.writelines(difflib.unified_diff(*lines,p.stem+'/before/'+n,p.stem+'/after/'+n,n=0))
assert not any(r[0]=='after' and r[6]=='失败' for r in rows)
from PIL import ImageChops
comparison={}
for p in sorted((root/'after').glob('*-*.png')):
    prev=Image.open(root/'before'/p.name).convert('RGB')
    curr=Image.open(p).convert('RGB')
    comparison[p.name]=dict(before=prev.size,after=curr.size,changedBox=ImageChops.difference(prev,curr).getbbox())
save(root/'pixels.json',comparison)
