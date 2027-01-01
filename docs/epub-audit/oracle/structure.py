"""Join each frozen normalized edit interval to its actual XHTML ancestry."""
import csv,sys,re
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET
from integrity import publication,clean,visible
from zipfile import ZipFile

def project(epub):
    pages,_,_=publication(epub)
    stream=[];owners=[]
    def emit(s,path):
        t=clean(s or '')
        stream.append(t)
        owners.extend([path]*len(t))
    def visit(node,path):
        if not visible(node):return
        tag=node.tag.split('}')[-1]
        name=tag+''.join('.'+x for x in node.get('class','').split() if not x.startswith(('docx-fmt-','docx-s-','docx-normalized')))
        path=path+'/'+name
        emit(node.text,path)
        for child in node:
            visit(child,path)
            emit(child.tail,path)
    with ZipFile(epub) as z:
        for file,text in pages:
            visit(ET.fromstring(z.read(file)).find('{*}body'),'')
    body=''.join(stream)
    assert body==clean(''.join(t for _,t in pages)),epub
    return body,owners

def records(root):
    for group in ['final','batch']:
        folder=root/group
        prev=None
        with (folder/'integrity/gaps.csv').open() as f:
            for row in csv.DictReader(f):
                book=row['book']
                if book!=prev:
                    body,owners=project(folder/(book+'.epub'))
                    prev=book
                i,j=int(row['b0']),int(row['b1'])
                assert body[i:j][:38]==row['outputPrefix']
                paths=list(dict.fromkeys(owners[i:j]))
                yield row,body[i:j],paths

def classify(r,text,paths):
    book=r['book']
    kinds=[]
    for p in paths:
        if p.endswith('/h1.unnumbered') and r['b0']=='0':k='chapter-title'
        elif '/math/' in p:k='math'
        elif 'docx-list-marker' in p or ('/li/' in p and text=='1.1一.') or (
             book.startswith(('C04','C10')) and re.search('/h[123]$',p)):k='number'
        elif 'docx-index-entry' in p:k='index-link'
        elif 'watermark-label' in p:k='watermark'
        elif 'docx-eq-' in p:k='eq-field'
        elif 'docx-ea-combine' in p:k='combine-brackets'
        elif 'docx-math-preview' in p:k='formula-preview'
        elif 'legacy-math' in p and '公式无法显示' in text:k='formula-diagnostic'
        elif book.startswith('REG-15') and text.endswith('HeaderSecret'):k='running-text'
        elif book.startswith('C15') and text in ('☒','☐','乙方案'):k='form'
        elif '/svg' in p and book.startswith('C08'):k='smartart'
        elif '/svg' in p and book.startswith('C09'):k='chart'
        else:raise ValueError((book,p,text[:30]))
        if k not in kinds:kinds.append(k)
    assert kinds and (not int(r['sourceLength']) or kinds==['index-link'])
    return '+'.join(kinds)

def ledger(root,out):
    counts=Counter()
    with out.open('w') as f:
        w=csv.writer(f,lineterminator='\n')
        for i,(r,t,paths) in enumerate(records(root),1):
            if i==1:w.writerow(['id',*r,'class','output','paths'])
            kind=classify(r,t,paths)
            counts[kind]+=1
            w.writerow([i,*r.values(),kind,t,'|'.join(paths)])
    print(sum(counts.values()),counts)

if __name__=='__main__':ledger(Path(sys.argv[1]),Path(sys.argv[2]))
