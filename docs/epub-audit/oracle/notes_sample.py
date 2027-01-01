"""Synthetic only. Use the existing styles scaffold and an embedded test image."""
from zipfile import ZipFile, ZipInfo
from pathlib import Path
import sample, sys, io
from sample import W,R

def run(s): return f'<w:r><w:t>{s}</w:t></w:r>'
def ref(s,i,k='footnote',mark=''):
    flag=' w:customMarkFollows="1"' if mark else ''
    t=f'<w:t>{mark}</w:t>' if mark else ''
    return f'<w:p>{run(s)}<w:r><w:{k}Reference w:id="{i}"{flag}/>{t}</w:r></w:p>'
def section(fmt):
    return f'<w:sectPr><w:footnotePr><w:numFmt w:val="{fmt}"/><w:numRestart w:val="eachSect"/></w:footnotePr><w:endnotePr><w:numFmt w:val="upperRoman"/></w:endnotePr></w:sectPr>'
def heading(s):
    return '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>'+run(s)+'</w:p>'
body=heading('甲章')+ref('初引',7)+ref('符号',8,mark='※')+ref('再引',7)+ref('尾甲',7,'endnote')
body+='<w:p><w:pPr>'+section('chineseCounting')+'</w:pPr></w:p>'+heading('乙章')
body+='<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>'+ref('表内',9)+'</w:tc></w:tr></w:tbl>'
body+='<w:p><w:r><w:pict><v:shape style="width:140pt;height:40pt"><v:textbox><w:txbxContent>'+ref('框内',10)+'</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>'
body+=ref('尾乙',8,'endnote')+section('upperLetter')
buf=io.BytesIO()
sample.make(buf)
with ZipFile(buf) as z: files={p:z.read(p).decode() for p in z.namelist()}
files['word/styles.xml']=sample.STYLES.replace('</w:styles>','<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>')
files['word/document.xml']=f'<w:document xmlns:w="{W}" xmlns:v="urn:schemas-microsoft-com:vml"><w:body>{body}</w:body></w:document>'
extra='''<w:hyperlink r:id="url"><w:r><w:t>链接</w:t></w:r></w:hyperlink><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath><w:r><w:drawing><wp:inline><wp:extent cx="300000" cy="300000"/><wp:docPr id="1" name="图" descr="图例"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="图"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img"/></pic:blipFill><pic:spPr><a:xfrm><a:ext cx="300000" cy="300000"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>'''+run('列表项')
for k,ids in [('footnote',[7,8,9,10]),('endnote',[7,8])]:
    notes=f'<w:{k} w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:{k}>'
    for i in ids:
        tag='※' if k=='footnote' and i==8 else f'<w:{k}Ref/>'
        if tag=='※': tag='<w:t>※</w:t>'
        notes+=f'<w:{k} w:id="{i}"><w:p><w:r>{tag}</w:r>'+run(k+str(i)+'注体')+(extra if k=='footnote' and i==9 else '')+f'</w:p></w:{k}>'
    files[f'word/{k}s.xml']=f'<w:{k}s xmlns:w="{W}" xmlns:r="{R}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">{notes}</w:{k}s>'
files['word/numbering.xml']=f'<w:numbering xmlns:w="{W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'
files['word/_rels/footnotes.xml.rels']=f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="url" Type="{R}/hyperlink" Target="https://example.org/" TargetMode="External"/><Relationship Id="img" Type="{R}/image" Target="media/n.png"/></Relationships>'
for k in ['footnotes','endnotes','numbering']:
    p='word/_rels/document.xml.rels'
    files[p]=files[p].replace('</Relationships>',f'<Relationship Id="{k}" Type="{R}/{k}" Target="{k}.xml"/></Relationships>')
    p='[Content_Types].xml'
    files[p]=files[p].replace('</Types>',f'<Override PartName="/word/{k}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.{k}+xml"/></Types>')
files[p]=files[p].replace('</Types>','<Default Extension="png" ContentType="image/png"/></Types>')
with ZipFile(next(Path('probe').glob('C08-*.docx'))) as z: files['word/media/n.png']=z.read('word/media/image1.png')
with ZipFile(sys.argv[1],'w') as z:
    for p,v in files.items(): z.writestr(ZipInfo(p),v)
