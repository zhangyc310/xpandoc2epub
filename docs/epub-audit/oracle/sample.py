"""Small, synthetic DOCX with individually identifiable runs. No converter imports."""
import sys
from zipfile import ZipFile
from pathlib import Path

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
STYLES = f'''<w:styles xmlns:w="{W}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:color w:val="125634"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Base"><w:name w:val="Base"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Derived"><w:name w:val="Derived"/><w:basedOn w:val="Base"/><w:rPr><w:i/><w:color w:val="2244AA"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Mark"><w:name w:val="Mark"/><w:rPr><w:color w:val="A12832"/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Secret"><w:name w:val="Secret"/><w:rPr><w:vanish/></w:rPr></w:style>
</w:styles>'''

def make(path):
    def para(text, style='', direct='', pp=''):
        ps=f'<w:pStyle w:val="{style}"/>' if style else ''
        return f'<w:p><w:pPr>{ps}{pp}</w:pPr><w:r><w:rPr>{direct}</w:rPr><w:t>{text}</w:t></w:r></w:p>'
    body = ''.join([
        para('ImplicitNormal'),
        para('ExplicitNormal','Normal'),
        para('ParentLevel','Base'),
        para('ChildLevel','Derived'),
        para('CharacterLayer','Derived','<w:rStyle w:val="Mark"/>'),
        para('DirectLayer','Derived','<w:rStyle w:val="Mark"/><w:b w:val="0"/><w:i w:val="0"/><w:color w:val="731284"/><w:sz w:val="24"/>','<w:jc w:val="right"/>'),
        para('PrivateValue','','<w:rStyle w:val="Secret"/>'),
        para('VisibleOverride','','<w:rStyle w:val="Secret"/><w:vanish w:val="0"/>'),
        para('ParagraphMarkOnly','Normal','','<w:rPr><w:b/><w:sz w:val="48"/></w:rPr>'),
        para('DefaultFontSize','Normal'),
    ])
    with ZipFile(path,'w') as z:
        z.writestr('[Content_Types].xml','''<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>''')
        for p, kind, target in [('_rels/.rels','officeDocument','word/document.xml'),('word/_rels/document.xml.rels','styles','styles.xml')]:
            z.writestr(p,f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/{kind}" Target="{target}"/></Relationships>')
        z.writestr('word/document.xml',f'<w:document xmlns:w="{W}"><w:body>{body}<w:sectPr/></w:body></w:document>')
        z.writestr('word/styles.xml',STYLES)

if __name__=='__main__':
    make(Path(sys.argv[1]))
