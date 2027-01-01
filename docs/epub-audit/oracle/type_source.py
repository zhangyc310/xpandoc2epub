"""Trusted local audit fixtures. Resolve the main part and publication spine."""
import json, sys, posixpath
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as E
from sample import W
root=Path(sys.argv[1])
def text(e):
    return ''.join(t.text or '' for t in e.iter('{%s}t'%W))
def props(e):
    return {i.tag.split('}')[-1]:{k.split('}')[-1]:v for k,v in i.attrib.items()} for i in e} if e is not None else {}
def read(src):
    z=ZipFile(src)
    part=next(i.get('Target') for i in E.fromstring(z.read('_rels/.rels')) if i.get('Type').endswith('/officeDocument')).lstrip('/')
    doc=E.fromstring(z.read(part))
    parents={child:p for p in doc.iter() for child in p}
    rows=[]
    for index,p in enumerate(doc.iter('{%s}p'%W),1):
        pos=0
        runs=[]
        for r in p.iterfind('{*}r'):
            ruby=r.find('{*}ruby')
            s=text(r if ruby is None else ruby.find('{*}rubyBase'))
            runs.append(dict(offset=[pos,pos+len(s)],value=s,props=props(r.find('{*}rPr')),
                rt=None if ruby is None else text(ruby.find('{*}rt')),rubyPr={} if ruby is None else props(ruby.find('{*}rubyPr'))))
            pos+=len(s)
        rows.append(dict(id=f'{part}#p{index}',p=props(p.find('{*}pPr')),cell=props(parents[p].find('{*}tcPr')),runs=runs))
    return rows
for src in map(Path,sys.argv[2:]):
    key=src.stem.split('-')[0]
    (root/(key+'.json')).write_text(json.dumps(read(src),ensure_ascii=False,indent=1))
    for engine in ('js','go'):
        z=ZipFile(root/(src.stem+'-'+engine+'.epub'))
        folder=root/(key+'-'+engine)
        opf=E.fromstring(z.read('META-INF/container.xml')).find('.//{*}rootfile').get('full-path')
        book=E.fromstring(z.read(opf))
        files={i.get('id'):posixpath.normpath(posixpath.join(posixpath.dirname(opf),i.get('href'))) for i in book.findall('.//{*}item')}
        spine=[files[i.get('idref')] for i in book.findall('.//{*}itemref')]
        for name in files.values():
            if name.endswith(('.xhtml','.css')):
                z.extract(name,folder)
        (folder/'spine.json').write_text(json.dumps(spine))
