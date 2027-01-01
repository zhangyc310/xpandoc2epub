"""Word body numbering, read directly from the regression DOCX parts."""
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
def val(node,key,default=None):
    child=node.find(W+key) if node is not None else None
    return child.get(W+'val',default) if child is not None else default

def format_value(n,fmt):
    if fmt=='decimal':return str(n)
    if fmt=='decimalZero':return f'{n:02d}'
    if fmt in ('lowerRoman','upperRoman') and 0<n<4000:
        s=''
        for unit,symbol in zip([1000,900,500,400,100,90,50,40,10,9,5,4,1],'M CM D CD C XC L XL X IX V IV I'.split()):
            count,n=divmod(n,unit)
            s+=count*symbol
        return s.lower() if fmt=='lowerRoman' else s
    if fmt in ('lowerLetter','upperLetter') and n>0:
        rep,index=divmod(n-1,26)
        return chr((97 if fmt=='lowerLetter' else 65)+index)*(rep+1)
    if fmt=='chineseCounting' and 0<=n<100:
        chars='零一二三四五六七八九'
        a,b=divmod(n,10)
        return chars[n] if not a else (chars[a] if a>1 else '')+'十'+(chars[b] if b else '')
    if fmt in ('decimalEnclosedCircleChinese','decimalEnclosedCircle') and 1<=n<=20:return chr(0x245f+n)
    raise ValueError((n,fmt))

def inventory(src):
    with ZipFile(src) as z:
        def xml(part):
            path=f'word/{part}.xml'
            return ET.fromstring(z.read(path)) if path in z.namelist() else ET.Element('empty')
        styles,defs,doc=map(xml,('styles','numbering','document'))
    byid={s.get(W+'styleId'):s for s in styles.findall(W+'style')}
    default=next((i for i,s in byid.items() if s.get(W+'type')=='paragraph' and s.get(W+'default') in ('1','true')),None)
    abstract={a.get(W+'abstractNumId'):a for a in defs.findall(W+'abstractNum')}
    nums={a.get(W+'numId'):a for a in defs.findall(W+'num')}
    counts={};parents={c:e for e in doc.iter() for c in e}
    def live(e):
        while e is not None:
            if e.tag in (W+'del',W+'moveFrom') or (e.tag==W+'tr' and e.find(W+'trPr/'+W+'del') is not None):return False
            e=parents.get(e)
        return True
    for pos,p in enumerate(doc.iter(W+'p'),1):
        if not live(p):continue
        pp=p.find(W+'pPr')
        style=val(pp,'pStyle',default)
        chain=[]
        while style in byid and style not in chain:
            chain.append(style)
            style=val(byid[style],'basedOn')
        props=[(s,byid[s].find(W+'pPr')) for s in reversed(chain)]+[('direct',pp)]
        values={};sources={}
        for origin,pr in props:
            if pr is None:continue
            for k in ('numId','ilvl','outlineLvl'):
                v=val(pr if k=='outlineLvl' else pr.find(W+'numPr'),k)
                if v is not None:values[k]=v;sources[k]=origin
        id=values.get('numId')
        if not id or id=='0':continue
        nm=nums[id]
        aid=val(nm,'abstractNumId')
        template=abstract[aid]
        link=val(template,'numStyleLink')
        if link:
            target=val(byid[link].find(W+'pPr/'+W+'numPr'),'numId')
            aid=val(nums[target],'abstractNumId')
            template=abstract[aid]
        levels={int(e.get(W+'ilvl')):e for e in template.findall(W+'lvl')}
        starts={}
        for override in nm.findall(W+'lvlOverride'):
            k=int(override.get(W+'ilvl'))
            lv=override.find(W+'lvl')
            if lv is not None:levels[k]=lv
            if val(override,'startOverride') is not None:starts[k]=int(val(override,'startOverride'))
        level=int(values.get('ilvl',0))
        if sources.get('ilvl')!='direct':
            for s in chain:
                linked=next((k for k,l in levels.items() if val(l,'pStyle')==s),None)
                if linked is not None:
                    level=linked;sources['ilvl']='lvl/pStyle:'+s
                    break
        lv=levels[level]
        counter=counts.setdefault(id,{})
        def start(k):return starts.get(k,int(val(levels.get(k),'start',1)))
        resets=[]
        for k in list(counter):
            if k>level and level<int(val(levels.get(k),'lvlRestart',k)):
                del counter[k]
                resets.append(k)
        action='advance' if level in counter else 'override' if level in starts else 'start'
        counter[level]=counter.get(level,start(level)-1)+1
        fmt=val(lv,'numFmt','decimal')
        text=val(lv,'lvlText',f'%{level+1}.')
        legal=lv.find(W+'isLgl') is not None and val(lv,'isLgl') not in ('0','off','false')
        def replace(m):
            k=int(m[1])-1
            if k>level:return ''
            return format_value(counter.get(k,start(k)),'decimal' if legal else val(levels[k],'numFmt','decimal'))
        if val(lv,'lvlPicBulletId') is not None:mark='[img]'
        elif fmt=='bullet':mark=text.translate(str.maketrans('\uf0b7\uf0d8\uf0a7\uf0fc','•➢▪✓'))
        else:mark=re.sub(r'%([1-9])',replace,text)
        body=''.join(t.text or '' for t in p.iter(W+'t') if live(t))
        outline=int(values.get('outlineLvl',9))
        yield dict(p=pos,text=''.join(body.split()),numId=id,abstract=aid,level=level,heading=outline+1 if outline<9 else 0,
                   origin=str(sources),template=text,fmt=fmt,legal=legal,restart=val(lv,'lvlRestart','default'),
                   action=action,reset=str(sorted(resets)),value=counter[level],expected=mark)
