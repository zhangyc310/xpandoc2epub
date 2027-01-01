"""C01 supplies document scaffolding only. All outlines drawn here."""
from sample import W,R
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
from pathlib import Path
from io import BytesIO
import sys

def face(name,rights):
    b=FontBuilder(1000,isTTF=True)
    glyphs={}
    for g in ['.notdef','triangle']:
        pen=TTGlyphPen(None)
        if g=='triangle':
            pen.moveTo((50,0))
            pen.lineTo((400,750))
            pen.lineTo((750,0))
            pen.closePath()
        glyphs[g]=pen.glyph()
    b.setupGlyphOrder(list(glyphs))
    b.setupCharacterMap({0xe111:'triangle'})
    b.setupGlyf(glyphs)
    b.setupHorizontalMetrics({g:(800,50) for g in glyphs})
    b.setupHorizontalHeader(ascent=800,descent=-200)
    b.setupNameTable(dict(familyName=name,styleName='Regular',psName=name,fullName=name))
    b.setupOS2(fsType=rights,sTypoAscender=800,sTypoDescender=-200,usWinAscent=800,usWinDescent=200)
    b.setupPost()
    b.font['head'].created=b.font['head'].modified=3700000000
    out=BytesIO()
    b.save(out)
    return out.getvalue()

template=next(Path('probe').glob('C01-*.docx'),Path(__file__).resolve().parents[1]/'fonts/before/Fonts.docx')
with ZipFile(template) as z:
    parts={n:z.read(n) for n in z.namelist()}
rows=[
 ('龘','eastAsia="PingFang SC"'),('𠀀','eastAsia="Songti SC"'),
 ('q\u0301','ascii="Arial"'),('✈︎','hAnsi="Arial"'),('∑∞≠','hAnsi="Arial"'),
 ('Bold','ascii="Arial"','<w:b/><w:i/>'),('Missing','ascii="AbsentAuditFace"'),
 ('Theme','asciiTheme="minorAscii"'),('سلام','cs="Arial"','<w:rtl/>'),
 ('é','hAnsi="Georgia"'),('\ue111','ascii="AuditTriangle" w:hAnsi="AuditTriangle" w:eastAsia="AuditTriangle"'),
 ('\uf0fc','ascii="Wingdings" w:hAnsi="Wingdings"')]
body=''
for t,a,*props in rows:
    body+=f'<w:p><w:r><w:rPr><w:rFonts w:{a}/>{"".join(props)}</w:rPr><w:t>{t}</w:t></w:r></w:p>'
body+='<w:p><w:r><w:rPr><w:rFonts w:hAnsi="Georgia" w:eastAsia="Songti SC"/></w:rPr><w:t>𮯰</w:t></w:r></w:p>'
for font,code in [('Wingdings','F0FC'),('Symbol','F061')]:
    body+=f'<w:p><w:r><w:sym w:font="{font}" w:char="{code}"/></w:r></w:p>'
parts['word/document.xml']=f'<w:document xmlns:w="{W}"><w:body>{body}<w:sectPr/></w:body></w:document>'
table=rels=''
key='00112233-4455-6677-8899-AABBCCDDEEFF'
mask=bytes.fromhex(key.replace('-',''))[::-1]*2
for i,name in enumerate(['AuditTriangle','AuditBlocked']):
    raw=face(name,2*i)
    parts[f'word/fonts/{i}.odttf']=bytes(x^y for x,y in zip(raw,mask))+raw[32:]
    table+=f'<w:font w:name="{name}"><w:embedRegular r:id="f{i}" w:fontKey="{{{key}}}"/></w:font>'
    rels+=f'<Relationship Id="f{i}" Type="{R}/font" Target="fonts/{i}.odttf"/>'
parts['word/fontTable.xml']=f'<w:fonts xmlns:w="{W}" xmlns:r="{R}">{table}</w:fonts>'
parts['word/_rels/fontTable.xml.rels']=f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{rels}</Relationships>'
if b'Extension="odttf"' not in parts['[Content_Types].xml']:
    parts['[Content_Types].xml']=parts['[Content_Types].xml'].replace(b'</Types>',b'<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/></Types>')
with ZipFile(sys.argv[1],'w') as z:
    for n,v in parts.items():
        z.writestr(ZipInfo(n),v,ZIP_DEFLATED)
