"""Read only our own synthetic EPUBs. Restore licensed test face for Chrome."""
import hashlib,sys,json
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from io import BytesIO
from fontTools.ttLib import TTFont
from sample import W,R

root=Path(sys.argv[1])
w='{'+W+'}'
with ZipFile(root/'Fonts.docx') as z:
    xml=lambda n: ET.fromstring(z.read('word/'+n))
    theme=xml('theme/theme1.xml').find('.//{*}minorFont/{*}latin').get('typeface')
    relations={r.get('Id'):r.get('Target') for r in xml('_rels/fontTable.xml.rels')}
    for i,entry in enumerate(xml('fontTable.xml')):
        ref=entry[0]
        raw=z.read('word/'+relations[ref.get('{'+R+'}id')])
        key=bytes.fromhex(ref.get(w+'fontKey').strip('{}').replace('-',''))[::-1]*2
        data=bytes(a^b for a,b in zip(raw,key))+raw[32:]
        font=TTFont(BytesIO(data))
        assert font['OS/2'].fsType==2*i and font.getBestCmap()[0xe111]=='triangle'
        if i==0:
            allowed=data
    expected=[]
    for i,r in enumerate(xml('document.xml').findall('.//'+w+'p/'+w+'r')):
        sym=r.find(w+'sym')
        if sym is not None:
            src=(sym.get(w+'font'),sym.get(w+'char'))
            t={('Wingdings','F0FC'):'✔',('Symbol','F061'):'α'}[src]
            family=''
        else:
            t=r.find(w+'t').text
            fonts=r.find('.//'+w+'rFonts')
            slot=['eastAsia','eastAsia','ascii','hAnsi','hAnsi','ascii','ascii','asciiTheme','cs','hAnsi','hAnsi','hAnsi','eastAsia'][i]
            family=fonts.attrib[w+slot]
            src=(slot,family,t)
            if family=='minorAscii':
                family=theme
            if family=='Wingdings' and t=='\uf0fc':
                t='✔'
        expected.append(dict(text=t,source=src,family=family))
(root/'expected.json').write_text(json.dumps(expected,ensure_ascii=False,indent=2))
for book in root.glob('*/*.epub'):
    dest=book.with_suffix('')
    with ZipFile(book) as z:
        z.extractall(dest)
    fonts=list(dest.rglob('*.ttf'))
    assert len(fonts)==int(book.parent.name=='true')
    if fonts:
        opf=ET.parse(next(dest.rglob('*.opf'))).getroot()
        uid=opf.find(".//*[@id='%s']"%opf.get('unique-identifier')).text
        path=fonts[0]
        assert ET.parse(dest/'META-INF/encryption.xml').find('.//{*}CipherReference').get('URI')==path.relative_to(dest).as_posix()
        key=hashlib.sha1(''.join(uid.split()).encode()).digest()
        data=bytes(v^key[i%20] if i<1040 else v for i,v in enumerate(path.read_bytes()))
        assert data==allowed
        path.write_bytes(data)
