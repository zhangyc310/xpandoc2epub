"""Independent, fixture-scoped Word and EPUB note graph audit."""
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
from copy import deepcopy
import sys, csv, json, hashlib, re, posixpath as pos

root=Path(sys.argv[1])
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
R='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
def sha(b):return hashlib.sha256(b).hexdigest()
def norm(s):return re.sub(r'\s+','',s)
def text(n):return norm(''.join(n.itertext()))
def xml(z,p):return E.fromstring(z.read(p),E.XMLParser(resolve_entities=False,no_network=True))
def value(e,k,default):
    x=e.find(W+k) if e is not None else None
    return x.get(W+'val',default) if x is not None else default

def source(path):
    z=ZipFile(path)
    doc=xml(z,'word/document.xml')
    rel={r.get('Type').split('/')[-1]:r.get('Target') for r in xml(z,'word/_rels/document.xml.rels')}
    settings=xml(z,'word/settings.xml') if 'word/settings.xml' in z.namelist() else E.Element('empty')
    notes={}; excluded=[]
    for k in ('footnote','endnote'):
        part='word/'+rel[k+'s']
        for n in xml(z,part):
            key=k+':'+n.get(W+'id')
            if n.get(W+'type','normal')!='normal':
                excluded.append([key,n.get(W+'type')]);continue
            notes[key]=(part,n)
    sections=list(doc.iter(W+'sectPr'))
    rows=[]; counters={}; sid=0
    # Paragraph properties precede runs, but the section includes that paragraph.
    for event,n in E.iterwalk(doc,events=('start','end')):
        if event=='end':
            if n.tag==W+'p' and n.find(W+'pPr/'+W+'sectPr') is not None:sid+=1
            continue
        if n.tag not in (W+'footnoteReference',W+'endnoteReference'):continue
        k=E.QName(n).localname[:-9]
        key=k+':'+n.get(W+'id')
        part,body=notes[key]
        pr=sections[sid].find(W+k+'Pr')
        if pr is None:pr=settings.find(W+k+'Pr')
        fmt=value(pr,'numFmt','decimal' if k=='footnote' else 'lowerRoman')
        restart=value(pr,'numRestart','continuous')
        scope=(k,sid if restart in ('eachPage','eachSect') else -1)
        index=counters.get(scope,int(value(pr,'numStart','1')))
        mark=n.getnext().text if n.get(W+'customMarkFollows') in ('1','true','on') else ''
        if not mark:counters[scope]=index+1
        digits={'decimalEnclosedCircleChinese':'①②③④⑤','upperLetter':'ABCDE','chineseCounting':'一二三四五',
                'lowerRoman':['i','ii','iii'],'upperRoman':['I','II','III']}
        label=mark or (str(index) if fmt=='decimal' else digits[fmt][index-1])
        context=norm(n.xpath('string(preceding::w:t[1])',namespaces={'w':W[1:-1]}))[-10:]
        content=norm(''.join(t.text or '' for t in body.iter(W+'t')))
        if mark:content=content.removeprefix(mark)
        rich={}
        for t in body.iter():
            rid=t.get(R+'embed') or t.get(R+'id')
            if rid:
                target=next(r.get('Target') for r in xml(z,'word/_rels/'+pos.basename(part)+'.rels') if r.get('Id')==rid)
                if t.get(R+'embed'):rich['image']=sha(z.read('word/'+target))
                else:rich['href']=target
            if t.tag==W+'numPr':rich['list']=value(t,'numId','')
            if t.tag.endswith('}oMath'):rich['math']=text(t)
        rows.append(dict(key=key,part=part,location=n.getroottree().getpath(n),section=sid+1,fmt=fmt,restart=restart,
                         context=context,label=label,body=content,rich=rich))
    return dict(sha256=sha(path.read_bytes()),excluded=excluded,refs=rows)

def load(path):
    z=ZipFile(path)
    opf=xml(z,'EPUB/content.opf')
    items={i.get('id'):i.get('href') for i in opf.findall('.//{*}item')}
    parts=['EPUB/'+items[r.get('idref')] for r in opf.findall('.//{*}itemref')]
    return z,{p:xml(z,p) for p in parts}

def resolve(p,h):
    f,frag=h.split('#')
    return (pos.normpath(pos.join(pos.dirname(p),f)) if f else p,frag)
def refs(d):
    return [(p,a) for p,x in d.items() for a in x.xpath('//*[@role="doc-noteref"]')]
def ids(d):
    return {(p,n.get('id')):n for p,x in d.items() for n in x.xpath('//*[@id]')}
def audit(z,d,rows):
    targets=ids(d); found=refs(d); results=[]; cursor=0
    for row in rows:
        errors=[]
        if cursor>=len(found) or not norm(found[cursor][1].xpath('string(preceding::text()[normalize-space()][1])')).endswith(row['context']):
            results.append(dict(errors=['引用缺失或上下文错位']));continue
        p,a=found[cursor];cursor+=1
        t=resolve(p,a.get('href')); n=targets[t]
        backs=n.xpath('.//*[@role="doc-backlink"]')
        if len(backs)!=1 or resolve(t[0],backs[0].get('href'))!=(p,a.get('id')):errors.append('返回错点')
        labels=n.xpath('.//*[@class="xp-note-label" or @class="footnote-label" or @class="endnote-label"]')
        label=text(labels[0]) if labels else str(n.getparent().index(n)+1)
        if text(a)!=row['label'] or label!=row['label']:errors.append('编号')
        clone=deepcopy(n)
        for e in clone.xpath('.//*[@role="doc-backlink" or @class="xp-note-label" or @class="footnote-label" or @class="endnote-label" or @class="docx-list-marker" or local-name()="math"]'):
            e.getparent().remove(e)
        if text(clone)!=row['body']:errors.append('注体')
        for key,v in row['rich'].items():
            if key=='image' and [sha(z.read(pos.normpath(pos.join(pos.dirname(t[0]),im.get('src'))))) for im in n.findall('.//{*}img')]!=[v]:errors.append('图')
            if key=='href' and v not in n.xpath('.//@href'):errors.append('链接')
            if key=='math' and v not in n.xpath('.//*[local-name()="mi"]/text()'):errors.append('公式')
            if key=='list' and not n.xpath('.//*[local-name()="ol"]/*[local-name()="li"]'):errors.append('列表')
        results.append(dict(ref=p+'#'+a.get('id'),target='#'.join(t),back=[b.get('href') for b in backs],
                            label=text(a)+'/'+label,bodyHash=sha(text(clone).encode()),errors=errors))
    if cursor!=len(found):raise ValueError(('extra refs',cursor,len(found),results[:2]))
    return results

def inject(z,d,rows):
    out={}
    for fault in ['注体','返回错点','编号']:
        copy=deepcopy(d); r=refs(copy); index=ids(copy)
        x,y=[index[resolve(p,a.get('href'))] for p,a in r[:2]]
        if fault=='注体':
            a,b=[next(e for e in n.iter() if (e.text or '').startswith('footnote')) for n in (x,y)]
            a.text,b.text=b.text,a.text
        elif fault=='返回错点':
            a,b=[n.xpath('.//*[@role="doc-backlink"]')[0] for n in (x,y)]
            a.set('href',b.get('href'))
        else:r[1][1].text=r[0][1].text
        hit=[(i,m['errors']) for i,m in enumerate(audit(z,copy,rows)) if m['errors']]
        assert hit==([(0,[fault]),(1,[fault])] if fault=='注体' else [(int(fault=='编号'),[fault])]),hit
        out[fault]=hit
    return out

sources={'Notes':source(root/'Notes.docx'),'C11':source(next(Path('probe').glob('C11-*.docx')))}
def dump(name,obj):(root/name).write_text(json.dumps(obj,ensure_ascii=False,indent=1)+'\n')
dump('source.json',sources)
graph={};negative={};failed=0
with (root/'notes.csv').open('w',newline='') as f:
    w=csv.writer(f,lineterminator='\n');w.writerow(['阶段','样本','定位','原稿依据','JS','Go','判定','原因','证据'])
    for stage in ('before-preview','final-preview','final'):
        if not (root/stage).exists():continue
        for name,src in sources.items():
            rows=src['refs']; pair=[]
            for eng in ('js','go'):
                file=next((root/stage).glob(name+'*-'+eng+'.epub'))
                report=json.loads((file.parent/'summary.json').read_text())
                record=next(r for r in report['results'] if r['engine']==eng and r['sample'].startswith(name))
                assert record['exit']==0 and record['inputSha256']==src['sha256'] and record['epubSha256']==sha(file.read_bytes())
                z,d=load(file); data=audit(z,d,rows)
                key=str(file.relative_to(root));graph[key]=data;pair.append(data)
                if stage=='final-preview' and name=='Notes':negative[eng]=inject(z,d,rows)
            for i,(r,a,b) in enumerate(zip(rows,*pair)):
                why=' '.join(k+':'+'、'.join(v['errors']) for k,v in [('js',a),('go',b)] if v['errors'])
                if stage.startswith('final') and why:failed+=1
                w.writerow([stage,name,r['location'],r['part']+' '+r['key']+' '+r['context']+' '+r['label'],
                            *[v.get('label','缺')+' '+v.get('target','') for v in (a,b)],'失败' if why else '通过',why or '注体、编号、回链及所列对象一致',f'graph.json {stage}/{name}* [{i}]'])
dump('graph.json',graph);dump('faults.json',negative)
print('final failures',failed)
assert not failed
