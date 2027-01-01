"""Independent Word list fixture. No engine imports."""
from zipfile import ZipFile
from pathlib import Path
import sys
from sample import W,R,make as base

def make(path):
    base(path)
    with ZipFile(path) as z: files={k:z.read(k).decode() for k in z.namelist()}
    files['[Content_Types].xml']=files['[Content_Types].xml'].replace('</Types>','<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>')
    rel='word/_rels/document.xml.rels'
    files[rel]=files[rel].replace('</Relationships>',f'<Relationship Id="rId2" Type="{R}/numbering" Target="numbering.xml"/></Relationships>')
    def num(id,l):return f'<w:numPr><w:ilvl w:val="{l}"/><w:numId w:val="{id}"/></w:numPr>'
    files['word/styles.xml']=files['word/styles.xml'].replace('</w:styles>',f'''<w:style w:type="paragraph" w:styleId="ListBase"><w:name w:val="ListBase"/><w:pPr>{num(1,0)}</w:pPr></w:style>
    <w:style w:type="paragraph" w:styleId="ListChild"><w:name w:val="ListChild"/><w:basedOn w:val="ListBase"/></w:style></w:styles>''')
    def level(i,fmt,text,extra=''):
        return f'<w:lvl w:ilvl="{i}"><w:start w:val="1"/><w:numFmt w:val="{fmt}"/>{extra}<w:lvlText w:val="{text}"/></w:lvl>'
    levels=level(0,'decimal','%1.')+level(1,'decimal','%1.%2.')+level(2,'lowerLetter','%3)','<w:lvlRestart w:val="0"/>')
    def instance(i,ov=''):return f'<w:num w:numId="{i}"><w:abstractNumId w:val="0"/>{ov}</w:num>'
    ov='<w:lvlOverride w:ilvl="1"><w:startOverride w:val="5"/></w:lvlOverride>'
    roman='<w:lvlOverride w:ilvl="0">'+level(0,'upperRoman','%1)')+'</w:lvlOverride>'
    files['word/numbering.xml']=f'<w:numbering xmlns:w="{W}"><w:abstractNum w:abstractNumId="0">{levels}</w:abstractNum>{instance(1,ov)}{instance(2)}{instance(3,roman)}</w:numbering>'
    body=''
    for name,i,l in [('Alpha',1,0),('Beta',1,1),('Gamma',1,2),('Delta',1,1),('Echo',1,2),('Foxtrot',1,0),('Golf',1,1),('Hotel',2,0),('India',1,0),('Juliet',3,0),('Kilo',3,1),('Lima',None,0),('Mike',0,0)]:
        prop=num(i,l) if i else '<w:pStyle w:val="ListChild"/>'+(num(0,0) if i==0 else '')
        body+=f'<w:p><w:pPr>{prop}</w:pPr><w:r><w:t>{name}</w:t></w:r></w:p>'
    files['word/document.xml']=f'<w:document xmlns:w="{W}"><w:body>{body}<w:sectPr/></w:body></w:document>'
    with ZipFile(path,'w') as z:
        for k,s in files.items():z.writestr(k,s)
if __name__=='__main__':make(Path(sys.argv[1]))
