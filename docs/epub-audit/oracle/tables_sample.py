"""Deterministic synthetic OOXML, including a local DrawingML relationship."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo
import sys, io
from PIL import Image
import grid_sample, sample

def cell(s, props='', extra=''):
    return f'<w:tc><w:tcPr>{props}</w:tcPr><w:p><w:r><w:t>{s}</w:t></w:r></w:p>{extra}</w:tc>'

def row(s, props=''):
    return f'<w:tr><w:trPr>{props}</w:trPr>{s}</w:tr>'

def table(n, rows, props=''):
    grid='<w:gridCol w:w="960"/>'*n
    return f'<w:tbl><w:tblPr>{props}</w:tblPr><w:tblGrid>{grid}</w:tblGrid>{rows}</w:tbl>'

def make(root):
    buf=io.BytesIO()
    grid_sample.make(buf)
    with ZipFile(buf) as z:
        files={k:z.read(k).decode() for k in z.namelist()}
    def save(name):
        with ZipFile(root/name,'w') as z:
            for k,v in files.items(): z.writestr(ZipInfo(k),v)
    save('Grid.docx')
    head='<w:tblHeader/>'
    span='<w:gridSpan w:val="2"/>'
    rows=row(''.join(cell(f'Group{i}',span) for i in range(6)),head)
    rows+=row(''.join(cell(f'H{i:02}') for i in range(12)),head)
    tail=lambda k: ''.join(cell(f'{k}{i:02}') for i in range(3,12))
    rows+=row(cell('A00')+cell('Pair',span+'<w:vMerge w:val="restart"/>')+tail('A'))
    rows+=row(cell('',span+'<w:vMerge/>')+tail('B'),'<w:gridBefore w:val="1"/>')
    nested=table(2,row(cell('In1')+cell('In2')))
    media=f'''<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1524000" cy="762000"/><wp:docPr id="1" name="Bars" descr="Bars"/>
    <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="bars.png"/><pic:cNvPicPr/></pic:nvPicPr>
    <pic:blipFill><a:blip r:embed="rBars"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
    <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1524000" cy="762000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'''
    math='<w:p><m:oMath><m:f><m:num><m:r><m:t>x</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></w:p>'
    rows+=row(cell('C00')+cell('Stop')+cell('')+cell('1234567890'*5)+cell('Nest','',nested+'<w:p/>')+cell('Pic','',media)+cell('Ratio','',math)+''.join(cell(f'C{i:02}') for i in range(7,11)), '<w:gridAfter w:val="1"/>')
    body=table(12,rows,'<w:tblW w:w="11520" w:type="dxa"/><w:tblInd w:w="-720" w:type="dxa"/>')
    files['word/document.xml']=f'''<w:document xmlns:w="{sample.W}" xmlns:r="{sample.R}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>{body}</w:body></w:document>'''
    files['[Content_Types].xml']=files['[Content_Types].xml'].replace('</Types>','<Default Extension="png" ContentType="image/png"/></Types>')
    rel='word/_rels/document.xml.rels'
    files[rel]=files[rel].replace('</Relationships>',f'<Relationship Id="rBars" Type="{sample.R}/image" Target="media/bars.png"/></Relationships>')
    img=Image.new('RGB',(160,80),'teal')
    img.paste('orange',(80,0,160,80))
    buf=io.BytesIO()
    img.save(buf,'PNG')
    files['word/media/bars.png']=buf.getvalue()
    save('Wide.docx')

if __name__=='__main__':make(Path(sys.argv[1]))
