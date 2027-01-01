"""Independent, fixture-specific source/EPUB coordinate and relationship checks."""
import csv, hashlib, json, shutil, subprocess, sys, tempfile
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from grid_verify import verify_cells
from integrity import publication
from word import W, read

R='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
def sha(b): return hashlib.sha256(b).hexdigest()
def dump(p,obj): p.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
def value(text,span=1,height=1,kind='td',media='',formula='',nested=False):
    return [text,span,height,kind,media,formula,nested]

def source(path):
    with ZipFile(path) as z:
        doc=ET.fromstring(z.read('word/document.xml'))
        rels={r.get('Id'):r.get('Target') for r in ET.fromstring(z.read('word/_rels/document.xml.rels'))}
        tables=read(path)['tables']
        out={}
        for i,(tbl,rows) in enumerate(zip(doc.iter(W+'tbl'),tables,strict=True)):
            for y,(tr,row) in enumerate(zip(tbl.findall(W+'tr'),rows,strict=True)):
                for x in range(row['gridBefore']):out[i,y,x]=value('',kind='gap')
                x=row['gridBefore']
                for tc,c in zip(tr.findall(W+'tc'),row['cells'],strict=True):
                    assert x==c['column'] and not c.get('warning')
                    if c['rowspan']:
                        text=''.join(t.text or '' for t in tc.findall('./'+W+'p//'+W+'t'))
                        blip=tc.find('./'+W+'p//{*}blip')
                        img=sha(z.read('word/'+rels[blip.get(R+'embed')])) if blip is not None else ''
                        frac=tc.find('./'+W+'p//{*}f')
                        math='/'.join(''.join(frac.find('{*}'+part).itertext()) for part in ['num','den']) if frac is not None else ''
                        out[i,y,x]=value(text,c['span'],c['rowspan'],'th' if row['header'] else 'td',
                                         img,math,tc.find(W+'tbl') is not None)
                    x+=c['span']
                for j in range(row['gridAfter']):out[i,y,x+j]=value('',kind='gap')
    return out,tables

def observed(file):
    out={}
    for i,t in enumerate(ET.parse(file).findall('.//{*}table')):
        occupied=set()
        if file.parents[2].name.startswith('Wide-') and i==0:
            head=t.findall('{*}thead/{*}tr')
            assert len(head)==2 and all(c.tag.endswith('}th') and c.get('scope','col') in ('col','colgroup') for r in head for c in r)
        rows=[r for group in t if group.tag.split('}')[-1] in ('thead','tbody','tfoot') for r in group.findall('{*}tr')]
        for y,row in enumerate(rows):
            x=0
            for cell in row:
                while (y,x) in occupied:x+=1
                w,h=int(cell.get('colspan',1)),int(cell.get('rowspan',1))
                tag=cell.tag.split('}')[-1]
                if set(cell.get('class','').split()) & {'docx-grid-spacer','docx-tc-spacer'}:tag='gap'
                img=cell.find('.//{*}img')
                digest=sha((file.parent/img.get('src')).read_bytes()) if img is not None else ''
                frac=cell.find('.//{*}mfrac')
                math='/'.join(''.join(part.itertext()) for part in frac) if frac is not None else ''
                nested=cell.find('.//{*}table') is not None
                for parent in list(cell.iter()):
                    for e in list(parent):
                        if e.tag.split('}')[-1] in ('table','math'):parent.remove(e)
                out[i,y,x]=value(''.join(cell.itertext()).strip(),w,h,tag,digest,math,nested)
                for yy in range(y,y+h):
                    for xx in range(x,x+w):
                        assert (yy,xx) not in occupied
                        occupied.add((yy,xx))
                x+=w
    return out

def headers(grid,k):
    i,y,x=k
    return [v[0] for (j,r,c),v in grid.items() if j==i and r<y and v[3]=='th'
            and c<x+grid[k][1] and x<c+v[1]]

def errors(exp,got):
    return [k for k in sorted(exp.keys()|got.keys()) if exp.get(k)!=got.get(k) or headers(exp,k)!=headers(got,k)]

def chapter(root,key):
    pages,_,_=publication(root/(key+'.epub'))
    paths=[root/key/name for name,_ in pages if '<table' in (root/key/name).read_text()]
    assert len(paths)==1
    return paths[0]

def check(root,samples,strict):
    summary=json.loads((root/'summary.json').read_text())
    assert len(summary['results'])==4
    for item in summary['results']:
        key=item['sample']+'-'+item['engine']
        report=json.loads((root/(key+'.json')).read_text())
        assert not item['exit'] and not report['messages'] and report['checker']['checkerVersion']=='5.3.0'
        assert item['epubSha256']==sha((root/(key+'.epub')).read_bytes())
        assert item['inputSha256']==sha((samples[0].parent/(item['sample']+'.docx')).read_bytes())
    cells,edges=verify_cells(root,samples)
    assert len(cells)==112 and all(not c['flags'] for c in cells)
    bad=[e for e in edges if e['verdict'] not in ('present','clear')]
    assert len(edges)==294
    views=json.loads((root/'view.json').read_text())['cases']
    assert {(v['key'],v['width'],v['scale']) for v in views}=={
        (s.stem+'-'+e,w,z) for s in samples for e in ('js','go') for w in (320,390,768) for z in (100,125,150,200)}
    if strict:
        assert not bad and all(not v['errors'] and (not v['key'].startswith('Wide') or v['scroll']>0) for v in views)
    with (root/'cells.csv').open('w') as f:
        writer=csv.writer(f,lineterminator='\n')
        writer.writerow(['sample','word/document.xml table/row/col','source','js','go','verdict','reason','evidence'])
        for path in samples:
            exp,tables=source(path)
            dump(root/(path.stem+'.word.json'),tables)
            a,b=[observed(chapter(root,path.stem+'-'+e)) for e in ('js','go')]
            assert not errors(exp,a)
            # Grid has firstRow formatting but no explicit header. Retain the inferred header as an observation.
            normal={k:v.copy() for k,v in b.items()}
            if path.stem=='Grid':
                for k,v in normal.items():
                    if k[1]==0 and v[3]=='th':v[3]='td'
            assert not errors(exp,normal)
            for k,v in sorted(exp.items()):
                def show(g):return json.dumps(g[k]+[headers(g,k)],ensure_ascii=False)
                verdict,reason='通过','内容、位置、跨度与显式表头'
                if v[3]=='gap':reason='缺格占位'
                elif not v[0]:reason='真实空格'
                elif v[2]>1:reason='续格归属及合并终止'
                if path.stem=='Grid':reason+='。仅首行样式，表头意图未知'
                writer.writerow([path.name,k,show(exp),show(a),show(b),verdict,reason,
                    path.stem+'.word.json | '+path.stem+'-js/EPUB/Text/ch001.xhtml | '+path.stem+'-go/EPUB/text/ch001.xhtml | grid/edges.csv'])
    print(root,len(bad),'edge errors',sum(bool(v['errors']) for v in views),'layout errors')

def negative(root,samples):
    exp,_=source(samples[1])
    results=[]
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        for key in ('Wide-js','Wide-go','Grid-js','Grid-go'):
            shutil.copytree(root/key,tmp/key)
        for eng in ('js','go'):
            key='Wide-'+eng
            file=tmp/chapter(root,key).relative_to(root)
            xml=file.read_text()
            for name,copy in [('control',xml),('column',xml.replace('>B03<','>@<').replace('>B04<','>B03<').replace('>@<','>B04<')),
                              ('merge',xml.replace('rowspan="2"','rowspan="3"'))]:
                file.write_text(copy)
                found=errors(exp,observed(file))
                assert bool(found)==(name!='control')
                results.append([eng,name,found])
            file.write_text(xml)
            css=next(f for f in (tmp/('Grid-'+eng)).rglob('*.css') if '#008800' in f.read_text())
            css.write_text(css.read_text().replace('#008800','#FF0000'))
        subprocess.run(['node',str(Path(__file__).with_name('tables_view.cjs')),str(tmp)],check=True)
        _,edges=verify_cells(tmp,samples)
        for eng in ('js','go'):
            bad=[e for e in edges if e['engine']==eng and e['verdict'] not in ('present','clear')]
            assert len(bad)==1 and bad[0]['verdict']=='color' and bad[0]['side']=='bottom'
            results.append([eng,'inherited border',bad])
    dump(root/'injections.json',results)

if __name__=='__main__':
    d=Path(sys.argv[1])
    samples=[d/'Grid.docx',d/'Wide.docx']
    for phase in ['before','scroll','after']:
        if (d/phase).exists():check(d/phase,samples,phase=='after')
    negative(d/'after',samples)
    with (d/'after/cells.csv').open() as src,(d/'cells.csv').open('w') as dst:
        rows=csv.reader(src)
        writer=csv.writer(dst,lineterminator='\n')
        writer.writerow(next(rows))
        for row in rows:
            row[-1]=' | '.join('after/'+part for part in row[-1].split(' | '))
            writer.writerow(row)
