"""Independent Word text inventory and EPUB package review. No converter imports."""
import csv,html,json,re,sys,unicodedata
from collections import Counter
from difflib import SequenceMatcher
from hashlib import sha256
from pathlib import Path
from urllib.parse import unquote,urljoin
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from word import W,attr,read

MC='{http://schemas.openxmlformats.org/markup-compatibility/2006}'
EP='{http://www.idpf.org/2007/ops}type'
SPECIAL={'noBreakHyphen':'\u2011','softHyphen':'\xad','tab':'\t','br':'\n','cr':'\n'}
def clean(s):
    return ''.join(unicodedata.normalize('NFC',s).split())

def inventory(path):
    """Rebuild XML order (including inline boxes); use style oracle only for effective flags."""
    private=[];stories={};unsupported=Counter()
    def extract(root,story):
        runs={r['id']:r for r in read(path,root)['runs']}
        ids={}
        for i,p in enumerate(root.iter(W+'p'),1):
            for j,r in enumerate(p.iter(W+'r'),1):ids[r]=f'p{i}/r{j}'
        result=[]
        def visit(el,key='',reason=''):
            tag=el.tag
            if tag==MC+'AlternateContent':
                choice=el.find(MC+'Choice')
                if choice is None:choice=el.find(MC+'Fallback')
                if choice is not None:visit(choice,key,reason)
                return
            if tag==W+'ruby':
                for k in ['rubyBase','rt']:
                    node=el.find(W+k)
                    if node is not None:visit(node,key,reason)
                return
            if tag in (W+'del',W+'moveFrom',W+'delText'):reason=tag.split('}')[-1]
            if tag==W+'tr' and el.find(W+'trPr/'+W+'del') is not None:reason='deleted-row'
            if tag==W+'r':
                key=ids.get(el,'')
                props=runs.get(key,{}).get('effective',{})
                if not reason:
                    reason=next((k for k in ('vanish','webHidden') if props.get(k)),'')
            if tag in (W+'t',W+'delText'):
                value=el.text or ''
                if reason:
                    if value.strip():private.append((story,key,reason,value))
                else:result.append((key,value))
                return
            if tag==W+'sym' and not reason:
                font,code=attr(el,'font'),attr(el,'char')
                if font=='Symbol' and code in ('F061','f061','0061'):result.append((key,'α'))
                else:unsupported[f'symbol:{font}:{code}']+=1
            if tag.startswith(W) and tag[len(W):] in SPECIAL and key and not reason:
                if tag!=W+'br' or attr(el,'type') not in ('column','page'):
                    result.append((key,SPECIAL[tag[len(W):]]))
            for child in el:visit(child,key,reason)
        visit(root)
        stories[story]=result
    with ZipFile(path) as z:
        extract(ET.fromstring(z.read('word/document.xml')).find(W+'body'),'body')
        for kind in ('footnote','endnote'):
            name='word/'+kind+'s.xml'
            if name not in z.namelist():continue
            for item in ET.fromstring(z.read(name)).findall(W+kind):
                if attr(item,'type') not in (None,'normal'):continue
                extract(item,kind+':'+str(attr(item,'id')))
        for name in z.namelist():
            if re.fullmatch(r'word/(header|footer)\d+\.xml',name):
                extract(ET.fromstring(z.read(name)),name)
    return stories,private,unsupported

def visible(el):
    typ=el.get(EP,'')
    if (el.tag.split('}')[-1] in ('script','style','annotation','title','desc') or
        el.get('role') in ('doc-noteref','doc-backlink') or 'hidden' in el.attrib or
        typ in ('footnotes','endnotes','rearnotes','footnote','endnote','rearnote') or
        'docx-tab-leader' in el.get('class','').split()):return ''
    if el.tag.endswith('}br'):return '\n'
    return (el.text or '')+''.join(visible(c)+(c.tail or '') for c in el)

def publication(epub):
    pages=[];parts={};notes=[]
    with ZipFile(epub) as z:
        root=ET.fromstring(z.read('META-INF/container.xml')).find('.//{*}rootfile').get('full-path')
        opf=ET.fromstring(z.read(root))
        manifest={n.get('id'):unquote(urljoin(root,n.get('href'))) for n in opf.findall('.//{*}item')}
        for n in opf.findall('.//{*}itemref'):
            name=manifest[n.get('idref')]
            body=ET.fromstring(z.read(name)).find('{*}body')
            if body is None:raise ValueError(name)
            if body.get(EP) not in ('titlepage','cover','toc') and not (
                    len(body)==1 and body[0].get(EP)=='titlepage'):
                pages.append((name,visible(body)))
        for info in z.infolist():
            data=z.read(info)
            # Raw scan covers binary payloads too. Parse XML to join split text nodes.
            text=data.decode('utf-8','replace') if info.filename.lower().endswith(
                ('.xml','.opf','.html','.xhtml','.svg','.ncx','.css','.js','.json','.txt')) else ''
            logical=''
            if text and text.lstrip().startswith('<'):
                try:
                    tree=ET.fromstring(data)
                    logical=''.join(tree.itertext())
                    for el in tree.iter():
                        if el.get(EP) in ('footnote','rearnote','endnote') or 'xp-endnote' in el.get('class','').split():
                            notes.append(clean(''.join(el.itertext())))
                except ET.ParseError:pass
            parts[info.filename]=(data,clean(html.unescape(unquote(text)))+'\0'+clean(logical))
    return pages,parts,notes

def leaks(parts,private,live):
    for story,key,reason,value in private:
        t=clean(value)
        if not t:continue
        hits=[name for name,(raw,text) in parts.items() if t in text or
              value.encode() in raw or (len(t)>=3 and value.encode('utf-16le') in raw)]
        status='absent'
        if hits:
            status='collision' if len(t)<2 or t in live else 'residual'
            # The two historical English deletions also occur as CSS selectors.
            if t in ('entry','big') and all(n.endswith('.css') for n in hits):
                pattern=r'\.docx-(?:index|toc)-entry|\.csl-entry|(?<=, )big(?=,)'
                if all(t not in re.sub(pattern,'',parts[n][0].decode()) for n in hits):
                    status='selector'
        yield [story,key,reason,len(t),sha256(t.encode()).hexdigest(),status,'|'.join(hits)]

def differences(a,b):
    """Offsets are relative to whole streams, so repeated occurrences cannot share a match."""
    for op,i,j,k,l in SequenceMatcher(None,a,b,autojunk=False).get_opcodes():
        if op=='equal':continue
        left,right=a[i:j],b[k:l]
        if op=='delete' and left in b:op='missing-or-moved'
        if op=='insert' and right in a:op='extra-or-moved'
        yield [op,i,j,k,l,left,right]


def separators(source,target):
    """Compare both sides of every in-text separator, retaining Unicode distinctions."""
    def positions(s):
        s=unicodedata.normalize('NFC',s)
        indexes=[i for i,c in enumerate(s) if not c.isspace()]
        return {i:s[x+1:y] for i,(x,y) in enumerate(zip(indexes,indexes[1:])) if y>x+1}
    src=positions(source);dst=positions(target)
    a,b=clean(source),clean(target)
    lookup={i+n:j+n for i,j,size in SequenceMatcher(None,a,b,autojunk=False).get_matching_blocks()
            for n in range(size)}
    for i,s in src.items():
        k=lookup.get(i);l=lookup.get(i+1)
        actual=dst.get(k,'')
        if k is None or l is None or k+1!=l:status='interrupted'
        elif s==actual:status='same'
        elif any(c in s for c in '\xa0\u202f\u3000'):status='special-change'
        elif not actual:status='no-text-gap'
        else:status='layout'
        yield [i,repr(s),repr(actual),status]

def run(folder,paths,batch=False):
    report=folder/'integrity';report.mkdir(exist_ok=True)
    summary=[];spaces=[];events=[];privacy=[];special=[];stories=[];fail=[]
    for src in paths:
        data,private,unsupported=inventory(src)
        raw=''.join(t for _,t in data['body']);a=clean(raw)
        owners=[key for key,t in data['body'] for _ in clean(t)]
        live=clean(''.join(t for seq in data.values() for _,t in seq))
        for engine in ['js','go']:
            name=(src.parent.name+'-' if batch else '')+src.stem+'-'+engine
            pages,parts,notes=publication(folder/(name+'.epub'))
            text=''.join(s for _,s in pages);b=clean(text)
            files=[f for f,s in pages for _ in clean(s)]
            changes=list(differences(a,b))
            spaces.extend([[name,*item] for item in separators(raw,text)])
            for op,i,j,k,l,left,right in changes:
                events.append([name,op,i,j,k,l,(owners[i:i+1] or ['end'])[0],(files[k:k+1] or ['end'])[0],
                               len(left),len(right),left[:38],right[:38]])
            results=list(leaks(parts,private,live))
            privacy.extend([[name,*x] for x in results])
            for key,seq in data.items():
                if key=='body':continue
                v=clean(''.join(t for _,t in seq))
                if not v:continue
                count=sum(v in n for n in notes) if ':' in key else b.count(v)
                stories.append([name,key,len(v),count])
            if src.stem=='Integrity':
                if a!=b or unsupported:fail.append(name+' body')
                for sentinel in ('SpaceA\xa0B　C\u202fD','HardA‑B\xadC','符号Ω±∞。©™→★😀α'):
                    if text.count(sentinel)!=1:fail.append(name+' special')
                if not re.search(r'BeforeTab[ \t]+AfterTab',text):fail.append(name+' tab')
                if not any(re.search(r'C(?:</[^>]+>)*<br\b',v[0].decode('utf8','ignore')) for k,v in parts.items() if k.endswith('.xhtml')):
                    fail.append(name+' break')
            for c in dict.fromkeys(raw):
                if c in '\n\t\xa0\u202f\u3000\u2011\xad' or unicodedata.category(c).startswith('S'):
                    special.append([name,'U+%04X'%ord(c),raw.count(c),text.count(c)])
            summary.append([name,len(a),len(b),len(changes),len(parts),sum(x[-2]=='residual' for x in results),json.dumps(unsupported)])
            if any(x[-2]=='residual' for x in results):fail.append(name+' leak')
            if src.stem=='Integrity' and (len(results)!=8 or any(x[-2]!='absent' for x in results)):
                fail.append(name+' canaries')
    for file,head,rows in [('summary','book source output gaps members residual unsupported',summary),
        ('spaces','book sourceOffset original output status',spaces),
        ('gaps','book kind a0 a1 b0 b1 run file sourceLength outputLength sourcePrefix outputPrefix',events),
        ('privacy','book story run reason length digest status members',privacy),
        ('symbols','book code source output',special),('stories','book story length occurrences',stories)]:
        with (report/(file+'.csv')).open('w') as f:
            csv.writer(f,lineterminator='\n').writerows([head.split(),*rows])
    print(len(summary),'books',len(events),'gaps',Counter(x[-2] for x in privacy))
    if fail:raise SystemExit(fail)
if __name__=='__main__':
    if len(sys.argv)<3:raise SystemExit('provide EPUB folder and DOCX paths or --batch')
    if sys.argv[2:]==['--batch']:
        run(Path(sys.argv[1]),sorted(Path('tests/fixtures').glob('*/*.docx')),True)
    else:run(Path(sys.argv[1]),list(map(Path,sys.argv[2:])))
