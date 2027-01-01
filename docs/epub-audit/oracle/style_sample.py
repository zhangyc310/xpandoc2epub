"""Deterministic OOXML fixture, version 1. Reuse only the C03 theme."""
import sys
from zipfile import ZipFile, ZipInfo
from sample import make, W, R

path=sys.argv[1]
make(path)
with ZipFile(path) as z:
    parts={n:z.read(n).decode() for n in z.namelist()}
with ZipFile(sys.argv[2]) as z:
    theme=z.read('word/theme/theme1.xml').decode().replace('等线 Light','Georgia')
styles=parts['word/styles.xml'].split('<w:style ')[0].replace('</w:rPr>', '<w:color w:val="123456"/></w:rPr>')
def style(key,parent='',r='',p='',kind='paragraph',extra=''):
    global styles
    base=f'<w:basedOn w:val="{parent}"/>' if parent else ''
    styles+=f'<w:style w:type="{kind}" w:styleId="{key}"><w:name w:val="{key}"/>{base}<w:pPr>{p}</w:pPr><w:rPr>{r}</w:rPr>{extra}</w:style>'
def layout(left,line,color):
    return f'<w:pBdr><w:left w:val="single" w:sz="8" w:color="{color}"/></w:pBdr><w:shd w:val="clear" w:fill="{color}"/><w:spacing w:line="{line}" w:lineRule="auto"/><w:ind w:left="{left}"/>'
style('Base',r='<w:rFonts w:asciiTheme="majorAscii"/><w:b/><w:i/><w:color w:val="FF0000" w:themeColor="accent1"/><w:sz w:val="30"/><w:u w:val="single"/>',p=layout(240,360,'DDEEFF'))
style('Mid','Base','<w:b w:val="0"/><w:color w:val="336699"/>')
style('Leaf','Mid','<w:b/>',layout(360,420,'FFEEDD'))
style('Ink',r='<w:b/><w:color w:val="771155"/><w:sz w:val="28"/>',kind='character')
style('Pen','Ink','<w:i/><w:color w:val="228844"/>',kind='character')
style('Lost','Absent','<w:i/>')
style('X','Y','<w:b/>')
style('Y','X','<w:i/>')
style('Grid',kind='table',extra='<w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="885522"/></w:rPr></w:tblStylePr>')
def row(key='',r='',p=''):
    ps=f'<w:pStyle w:val="{key}"/>' if key else ''
    return f'<w:p><w:pPr>{ps}{p}</w:pPr><w:r><w:rPr>{r}</w:rPr><w:t>Echo</w:t></w:r></w:p>'
pen='<w:rStyle w:val="Pen"/>'
body=row()+row('Base')+row('Mid')+row('Leaf')+row('Leaf',pen)+row('Leaf',pen+'<w:rFonts w:ascii="Verdana"/><w:b w:val="0"/><w:i w:val="0"/><w:color w:val="995511"/><w:sz w:val="24"/><w:u w:val="none"/>',layout(180,300,'EEFFDD'))
body+=row('Base','<w:b w:val="0"/><w:i w:val="0"/><w:u w:val="none"/>')+row('Lost')+row('X')
body+='<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/><w:tblLook w:val="0020" w:firstRow="1"/></w:tblPr><w:tblGrid><w:gridCol w:w="4500"/></w:tblGrid><w:tr><w:tc>'+row()+row('Base')+'</w:tc></w:tr></w:tbl>'
body+=row(p='<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
parts['word/document.xml']=f'<w:document xmlns:w="{W}"><w:body>{body}<w:sectPr/></w:body></w:document>'
if '--default-on' in sys.argv:
    styles=styles.replace('<w:rPrDefault><w:rPr>','<w:rPrDefault><w:rPr><w:b/>')
parts['word/styles.xml']=styles+'</w:styles>'
number=f'<w:numbering xmlns:w="{W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:color w:val="551199"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'
for i,(kind,name,data) in enumerate([('theme','theme/theme1.xml',theme),('numbering','numbering.xml',number)],2):
    parts['word/'+name]=data
    ct='theme' if i==2 else 'wordprocessingml.numbering'
    for key,end,xml in [('word/_rels/document.xml.rels','Relationships',f'<Relationship Id="rId{i}" Type="{R}/{kind}" Target="{name}"/>'),('[Content_Types].xml','Types',f'<Override PartName="/word/{name}" ContentType="application/vnd.openxmlformats-officedocument.{ct}+xml"/>')]:
        parts[key]=parts[key].replace('</'+end+'>',xml+'</'+end+'>')
with ZipFile(path,'w') as z:
    for name,data in parts.items():z.writestr(ZipInfo(name),data)
