"""Publication-level checks not covered by CSS comparison."""
import sys, re, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urljoin, unquote

base=Path(sys.argv[1])
def book(folder, key, engine):
    z=zipfile.ZipFile(next((base/folder).glob(key+'*-'+engine+'.epub')))
    return {p:ET.fromstring(z.read(p)) for p in sorted(z.namelist()) if p.endswith('.xhtml') and not p.endswith('nav.xhtml')}
def text(el):
    return re.sub(r'\s+','',''.join(el.itertext()))
def items(doc,tag):
    return [e for root in doc.values() for e in root.findall('.//{*}'+tag)]
def target(path,anchor):
    return unquote(urljoin(path,anchor.get('href')))
def notes(doc):
    index={p+'#'+e.get('id'):e for p,d in doc.items() for e in d.iter() if e.get('id')}
    pairs=[]
    for p,d in doc.items():
        for a in d.findall('.//{*}a'):
            if a.get('role')!='doc-noteref':continue
            key=target(p,a)
            note=index[key]
            back=[b for b in note.findall('.//{*}a') if target(key,b)==p+'#'+a.get('id')]
            assert len(back)==1,(key,p,a.attrib)
            assert len(text(note))>len(text(back[0]))
            body=text(note).removesuffix(text(back[0]))
            if engine=='go' or note.find(".//{*}span[@class='endnote-label']") is not None:
                assert body.startswith(text(a))
                body=body.removeprefix(text(a))
            pairs.append((text(a),body))
    assert len(pairs)==14,pairs
    return pairs
def math(folder,engine):
    z=zipfile.ZipFile(base/folder/('public-samples-'+engine+'.epub'))
    return re.findall(rb'<math\b.*?</math>',z.read(next(p for p in z.namelist() if p.endswith('/ch001.xhtml'))),re.S)
def ranges(path):
    return re.findall(r'(0x[0-9a-f]+),\s*(0x[0-9a-f]+)',Path(path).read_text().lower())
lua=ranges('filters/lib/east-asian-width.lua')
assert len(lua)==128 and lua==ranges('docx-js/packages/rich-objects/src/east-asian/east-asian-width.ts')
for engine in ['js','go']:
    assert len(math('math',engine))==37 and math('math',engine)==math('final',engine)
    def probe(key):return book('final',key,engine)
    paired=notes(probe('C11'))
    print(engine,'notes',[(label,len(body)) for label,body in paired])
    doc=probe('C04')
    headings=[e for root in doc.values() for e in root.iter() if re.search(r'}h[1-6]$',e.tag)]
    heading_markers={e for h in headings for e in h.findall('.//{*}span')}
    desc={
        'notes':paired,
        'headings':[text(e) for root in probe('C04').values() for e in root.iter() if re.search(r'}h[1-6]$',e.tag) and not text(e).startswith('C04')],
        'markers':[text(e) for e in items(doc,'span') if 'docx-list-marker' in e.get('class','').split() and text(e) and e not in heading_markers],
        'spans':[(e.get('rowspan','1'),e.get('colspan','1'),text(e)[:20]) for root in probe('C07').values() for e in root.iter() if e.get('rowspan') or e.get('colspan')],
        'ruby':[text(e) for e in items(probe('C14'),'ruby')],
        'chart labels':[text(e) for e in items(probe('C09'),'text')],
        'refs':[text(e) for e in items(probe('C10'),'a')],
    }
    if engine=='js': ref=desc
    else:
        for k,v in desc.items():
            print(k,len(ref[k]),len(v),v==ref[k])
            assert v and v==ref[k],k
    forms=''.join(text(d) for d in probe('C15').values())
    for val in ['默认文字','☒','☐','乙方案']:assert val in forms,val
    for case in ['no','tracked']:
        doc=book('final-fixtures','upstream-3.13-field_'+case+'_instrText',engine)
        assert any('TargetB' in text(d) for d in doc.values())
