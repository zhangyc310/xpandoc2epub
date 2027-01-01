"""Word body and notes vs spine MathML. Synthetic legacy expectations follow fixture recipes."""
import csv,json,sys,re
from collections import defaultdict,Counter
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from urllib.parse import unquote,urljoin
from hashlib import sha256
from integrity import clean,publication,EP,W
from math_tree import word,mathml,show,tag,OM,ML
R='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
LEGACY=Path('sites-docx/tests/fixtures/legacy-math')
BASE=['fraction(a,b)','scripts(x,i,2)','scripts(12,,2)','limits(∑,i,n)x','scripts(∫,0,1)x',
      'table(row(a,b),row(c,d))','(x)','limits(x,,¯)','sin(x)','table(row(a=b),row(c=d))']
EXT=['multi(x,i,2,pre(),a,b)','multi(x,pre(),a,b,c,d)','multi(12,pre(),,n)',
     'scripts(,scripts(S,0,),)','a+multi(,pre(),b,)','multi(x,pre(),,‵)+enclose:horizontalstrike(y)']
EXT+=['limits(limits(←,,→),b,a)']*3+['limits(limits(↽,,⇀),b,a)']*3+['table(row(a,b),row(c,d))','multi(x,pre(),i,n)','x']

def legacy_expected(stem,story,index):
    if stem=='structures':
        if story.startswith('footnote'):return 'root(x,3)'
        return (BASE*2+['α+scripts(x,,2)']*4)[index]
    if stem=='extensions':return EXT[index]
    if stem=='fallbacks':return 'preview' if index<9 else 'failed'
    if stem=='extensions-invalid':return 'failed'
    raise ValueError(stem)

def source(path):
    result=defaultdict(list)
    with ZipFile(path) as z:
        order={}
        for node in ET.fromstring(z.read('word/document.xml')).iter():
            if node.tag in (W+'footnoteReference',W+'endnoteReference'):
                order.setdefault(tag(node).replace('Reference','')+':'+node.get(W+'id'),len(order)+1)
        for file in ('word/document.xml','word/footnotes.xml','word/endnotes.xml'):
            if file not in z.namelist():continue
            xml=ET.fromstring(z.read(file))
            rel='word/_rels/'+file.split('/')[-1]+'.rels'
            targets={r.get('Id'):urljoin(file,r.get('Target')) for r in ET.fromstring(z.read(rel)) if r.get('TargetMode')!='External'} if rel in z.namelist() else {}
            notes=[e for e in xml if tag(e) in ('footnote','endnote')] if file!='word/document.xml' else [xml]
            for part in notes:
                story='body' if part is xml else tag(part)+':'+part.get(W+'id')
                history=[]
                def visit(e,cell=False):
                    name=tag(e)
                    if e.tag in (W+'del',W+'moveFrom') or (name=='tr' and e.find(W+'trPr/'+W+'del') is not None):return
                    if e.tag==W+'t':history.append(clean(e.text or ''))
                    native=e.tag==OM+'oMath'
                    ole=e.find('.//{*}OLEObject') if e.tag==W+'object' else None
                    obj=ole if ole is not None and ole.get('ProgID','').startswith(('Equation.','MathType')) else None
                    if path.stem=='structures' and e.tag==W+'pict':obj=e.find('.//{*}imagedata')
                    if native or obj is not None:
                        seq=result[story]
                        ref='' if native else obj.get(R,'')
                        target=targets.get(ref,'')
                        tree=word(e) if native else None
                        if path.stem=='public-samples' and not native:
                            from mtef import Reader
                            provenance=json.loads((LEGACY/'public-provenance.json').read_text())['files'][len(seq)]
                            data=z.read(target)
                            reader=Reader(data)
                            assert sha256(data).hexdigest()==provenance['sha256'] and reader.version==provenance['mtefVersion']
                            tree=reader.tree()
                        seq.append(dict(source=file,story=story,location='body' if story=='body' else 'note:'+str(order[story]),p=pos,cell=cell,kind='OMML' if native else 'legacy',
                            ref=ref,target=target,digest=sha256(z.read(target)).hexdigest() if target in z.namelist() else '',
                            anchor=''.join(history)[-10:],expected=show(tree) if tree is not None else legacy_expected(path.stem,story,len(seq)),tree=tree))
                        history.clear()
                        return
                    for child in e:visit(child,cell or name=='tc')
                pos=0
                # Walk exactly once, including tables. Record paragraph identity separately.
                def walk(e,cell=False):
                    nonlocal pos
                    if e.tag in (W+'del',W+'moveFrom') or (e.tag==W+'tr' and e.find(W+'trPr/'+W+'del') is not None):return
                    if e.tag==W+'p':
                        pos+=1
                        visit(e,cell)
                    else:
                        for child in e:walk(child,cell or e.tag==W+'tc')
                walk(part)
    return result

def preview(e,parts,file):
    svg=e.find('.//{*}svg')
    if svg is None:
        img=e.find('.//{*}img')
        if img is None:return False
        key=unquote(urljoin(file,img.get('src','')))
        if key not in parts:return False
        svg=ET.fromstring(parts[key][0])
    return tag(svg)=='svg' and 'α+x2' in clean(''.join(svg.itertext()))

def extract(epub):
    pages,parts,_=publication(epub)
    result=defaultdict(list)
    note_ids={}
    history=defaultdict(list)
    for file,_ in pages:
        body=ET.fromstring(parts[file][0]).find('{*}body')
        for a in body.findall('.//{*}a'):
            if a.get('role')=='doc-noteref' or a.get(EP)=='noteref':
                note_ids.setdefault(urljoin(file,a.get('href','')),len(note_ids)+1)
        def visit(e,story='body',cell=False):
            name=tag(e)
            if e.get(EP) in ('footnote','endnote','rearnote'):
                story='note:'+str(note_ids.get(file+'#'+e.get('id',''),'unlinked'))
            if e.get('role') in ('doc-noteref','doc-backlink') or name in ('script','style','title'):return
            legacy='legacy-math' in e.get('class','').split()
            if legacy or e.tag==ML+'math':
                roots=list(e.iter(ML+'math'))
                assert len(roots)<=1,(epub,file)
                tree=mathml(roots[0]) if roots else None
                if roots:
                    assert tree and not any(tag(n) in ('merror','script') for n in roots[0].iter())
                    status='structured'
                elif preview(e,parts,file):status='preview'
                elif '公式无法显示' in ''.join(e.itertext()):status='failed'
                else:status='invalid'
                result[story].append(dict(file=file,cell=cell,kind='legacy' if legacy else 'OMML',
                    reduced=bool(roots and any(n.get('displaystyle')=='false' and n.find(ML+'mfrac') is not None for n in roots[0].iter(ML+'mstyle'))),
                    status=status,anchor=''.join(history[story])[-10:],tree=tree,expr=show(tree) if roots else status,
                    display=roots[0].get('display','inline') if roots else '',shape=' '.join(tag(n) for n in roots[0].iter()) if roots else ''))
                history[story].clear()
                return
            history[story].append(clean(e.text or ''))
            for child in e:
                visit(child,story,cell or name in ('td','th'))
                history[story].append(clean(child.tail or ''))
        visit(body)
    return result

def equivalent(tree):
    """Normalize known alternative encodings; never reorder arbitrary rows/operands."""
    out=[]
    for atom in tree:
        if isinstance(atom,str):
            if atom=='\u2061' and ''.join(x for x in out[-3:] if isinstance(x,str)).endswith(('sin','ln')):continue
            out.append(atom)
            continue
        name,*args=atom
        args=list(map(equivalent,args))
        if name=='table' and len(args) in (3,4) and all(len(r)==1 and len(r[0])==2 and r[0][0]=='row' for r in args):
            cells=[r[0][1] for r in args]
            for i in (0,1):
                if (cells[i],cells[i+1]) in ((('→',),('←',)),(('⇀',),('↽',))) and len(cells)-i<=3:
                    name='limits'
                    args=[(('limits',cells[i+1],(),cells[i]),),cells[i+2] if i+2<len(cells) else (),cells[0] if i else ()]
                    break
        out.append((name,*args))
    return tuple(out)

def audit(src,files):
    original=source(src)
    results=[extract(f) for f in files]
    expected={items[0]['location']:len(items) for items in original.values()}
    for file,output in zip(files,results):
        assert expected=={k:len(items) for k,items in output.items()},(file,expected,list(output))
    for items in original.values():
        for i,s in enumerate(items):
            scope=s['location']
            a,b=[result[scope][i] for result in results]
            issues=[]
            for en,r in [('js',a),('go',b)]:
                if r['cell']!=s['cell'] or not r['anchor'].endswith(s['anchor']):issues.append(en+'-position')
                if src.stem=='public-samples' and i==31 and not r.get('reduced'):issues.append(en+'-small-fraction')
                if r['kind']!=s['kind']:issues.append(en+'-source')
                if s['tree'] is not None:
                    if r['tree'] is None or equivalent(r['tree'])!=s['tree']:issues.append(en+('-omml' if s['kind']=='OMML' else '-mtef'))
                else:
                    expr=show(equivalent(r['tree'])) if r['tree'] else r['status']
                    if expr!=s['expected']:issues.append(en+'-recipe')
            if equivalent(a['tree'] or ())!=equivalent(b['tree'] or ()):issues.append('pair')
            yield dict(book=src.stem,index=i+1,**{k:v for k,v in s.items() if k!='tree'},
                **{en+'_'+k:v for en,r in [('js',a),('go',b)] for k,v in r.items() if k!='tree'},
                representation='same' if a['tree']==b['tree'] else 'different',
                verdict=','.join(issues) or 'ok')

def write(path,rows):
    with path.open('w') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    print(len(rows),Counter(r['verdict'] for r in rows),Counter(r['js_status'] for r in rows))

def report(root,probe,out,baseline=False):
    for item in json.loads((LEGACY/'manifest.json').read_text()):
        assert sha256((LEGACY/item['file']).read_bytes()).hexdigest()==item['sha256']
    rows=[]
    for folder,paths in [('final',[root/'Cascade.docx',*sorted(Path('probe').glob('C??-*.docx')),*sorted(LEGACY.glob('*.docx'))]),
                         ('batch',sorted(Path('tests/fixtures').glob('*/*.docx'))),('privacy',[root/'Integrity.docx'])]:
        for src in paths:
            key=(src.parent.name+'-' if folder=='batch' else '')+src.stem
            rows.extend(audit(src,[root/folder/(key+'-'+en+'.epub') for en in ('js','go')]))
    phase='before' if baseline else 'final-probes'
    rows.extend(audit(probe/'Math.docx',[probe/phase/('Math-'+en+'.epub') for en in ('js','go')]))
    write(out,rows)
    if baseline:return
    assert Counter(r['kind'] for r in rows)=={'OMML':39,'legacy':94}
    for en in ('js','go'):
        assert Counter(r[en+'_status'] for r in rows)=={'structured':117,'failed':7,'preview':9}
    assert len(rows)==133 and all(r['verdict']=='ok' for r in rows)
if __name__=='__main__':report(*map(Path,sys.argv[1:]))
