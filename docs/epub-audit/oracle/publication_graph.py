"""Independent fixture oracle. No producer imports."""
import re,posixpath as path,xml.etree.ElementTree as ET
from urllib.parse import unquote,urlsplit
from hashlib import sha256
from zipfile import ZipFile

def files(p):
    with ZipFile(p) as z:return {n:z.read(n) for n in z.namelist() if not n.endswith('/')}
def digest(b):return sha256(b).hexdigest()
def resolve(n,url):
    part=unquote(urlsplit(url).path)
    return path.normpath(path.join(path.dirname(n),part)) if part else n
def graph(f,cover):
    errors=set()
    container='META-INF/container.xml'
    opf=ET.fromstring(f[container]).find('.//{*}rootfile').get('full-path')
    pkg=ET.fromstring(f[opf])
    manifest={el.get('id'):resolve(opf,el.get('href')) for el in pkg.find('{*}manifest')}
    spine=[manifest[e.get('idref')] for e in pkg.find('{*}spine')]
    edges={container:[opf],opf:spine.copy()}
    types={}
    covers=[]
    for el in pkg.find('{*}manifest'):
        n=manifest[el.get('id')]
        types[n]=el.get('media-type')
        if 'cover-image' in el.get('properties','').split():covers.append(n)
        if 'nav' in el.get('properties','').split() or el.get('id')==pkg.find('{*}spine').get('toc'): edges[opf].append(n)
        if n not in f:errors.add('missing')
        expected={'.png':'image/png','.css':'text/css','.xhtml':'application/xhtml+xml','.ncx':'application/x-dtbncx+xml','.woff':'font/woff'}.get(path.splitext(n)[1])
        if expected and types[n]!=expected:errors.add('mime')
        if n.endswith('.png') and not f.get(n,b'').startswith(b'\x89PNG'):errors.add('mime')
    imgs=[]
    for n in types:
        urls=[]
        if n.endswith(('.xhtml','.ncx','.svg')):
            for el in ET.fromstring(f[n]).iter():
                for key,u in el.attrib.items():
                    if key.split('}')[-1] in ('src','href'):urls.append(u)
        elif n.endswith('.css'):
            urls=re.findall(r'''(?:url\(\s*|@import\s+(?!url\())["']?([^"'\s)]+)''',f[n].decode())
        for u in urls:
            if urlsplit(u).scheme:continue
            target=resolve(n,u)
            edges.setdefault(n,[]).append(target)
            if target not in f:errors.add('url')
            elif target not in types:errors.add('unregistered')
            elif '#' in u and unquote(u.split('#',1)[1]) not in {e.get('id') for e in ET.fromstring(f[target]).iter()}:errors.add('fragment')
    for n in spine:
        if n.endswith('cover.xhtml'):continue
        imgs.extend(digest(f.get(resolve(n,e.get('src')),b'')) for e in ET.fromstring(f[n]).iterfind('.//{*}img'))
    if cover and (len(covers)!=1 or f.get(covers[0])!=cover or covers[0] not in edges.get(spine[0],[])):errors.add('cover')
    seen=set()
    queue=[container]
    while queue:
        n=queue.pop()
        if n not in seen:
            seen.add(n)
            queue.extend(edges.get(n,[]))
    if set(f)-seen-{"mimetype","META-INF/com.apple.ibooks.display-options.xml"}:errors.add('orphan')
    if any(b'PrivateUser123' in b for b in f.values()):errors.add('private')
    md={el.tag.split('}')[-1]:el.text for el in pkg.find('{*}metadata') if el.tag.startswith('{http://purl.org/dc/elements/1.1/}')}
    if not any(e.get('id')==pkg.get('unique-identifier') for e in pkg.findall('.//{*}identifier')):errors.add('uid')
    return dict(opf=opf,metadata=md,manifest=types,spine=spine,edges=edges,images=imgs,errors=sorted(errors))

def mutations(f,cover):
    g=graph(f,cover)
    opf=g['opf']
    css=next(n for n in g['manifest'] if n.endswith('.css'))
    pkg=ET.fromstring(f[opf])
    m=pkg.find('{*}manifest')
    pic=next(e for e in m if e.get('media-type')=='image/png' and not e.get('properties'))
    front=next(e for e in m if e.get('properties')=='cover-image')
    tests={}
    def check(key,updates):
        tests[key]=graph({**f,**updates},cover)['errors']
    check('cover',{resolve(opf,front.get('href')):f[resolve(opf,pic.get('href'))]})
    check('private',{path.dirname(opf)+'/private.txt':b'PrivateUser123'})
    pic.set('media-type','image/jpeg')
    check('mime',{opf:ET.tostring(pkg)})
    pic.set('media-type','image/png')
    m.remove(pic)
    check('unregistered',{opf:ET.tostring(pkg)})
    m.append(pic)
    nested={css:b'@import "sub/one.css";\n'+f[css]}
    for i,(url,data) in enumerate([('sub/one.css',b'@import url("two.css");'),('sub/two.css',b'body{color:black}')]):
        n=resolve(css,url)
        nested[n]=data
        ET.SubElement(m,pic.tag,{'id':f'extra{i}','href':path.relpath(n,path.dirname(opf)),'media-type':'text/css'})
    nested[opf]=ET.tostring(pkg)
    check('control',nested)
    nested[n]+=b'@font-face{src:url("../missing.woff")}'
    check('url',nested)
    return tests
