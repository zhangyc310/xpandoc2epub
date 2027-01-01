"""Synthetic probes only. Plain strings are deliberate leakage canaries."""
from pathlib import Path
from zipfile import ZipFile
import sample,sys

def make(path):
    sample.make(path)
    with ZipFile(path) as z:
        files={n:z.read(n).decode() for n in z.namelist()}
    def run(text,props=''):
        return f'<w:r><w:rPr>{props}</w:rPr><w:t xml:space="preserve">{text}</w:t></w:r>'
    def para(*items):
        return '<w:p>'+''.join(items)+'</w:p>'
    body=para('<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>',run('StartAlpha'),run('HiddenHeading737','<w:vanish/>'))+para(run('VisibleLeft'),run('HiddenDirect731','<w:vanish/>'),
        run('HiddenWeb732','<w:webHidden/>'),run('HiddenInherited733','<w:rStyle w:val="Secret"/>'),
        run('VisibleRight'),run('WebStyle738','<w:rStyle w:val="WebPrivate"/>'),run('WebOverride','<w:rStyle w:val="WebPrivate"/><w:webHidden w:val="0"/>'))+para(run('VisibleOverride','<w:rStyle w:val="Secret"/><w:vanish w:val="0"/>'))
    body+=para('<w:del w:id="1" w:author="Test"><w:r><w:delText>RemovedText734</w:delText></w:r></w:del>',
        '<w:ins w:id="2" w:author="Test">'+run('InsertedBeta')+'</w:ins>',
        '<w:moveFrom w:id="3" w:author="Test">'+run('MovedPrivate735')+'</w:moveFrom>',
        '<w:moveTo w:id="4" w:author="Test">'+run('MovedGamma')+'</w:moveTo>')
    body+=para(run('符号Ω±∞。©™→★😀'),'<w:r><w:sym w:font="Symbol" w:char="F061"/></w:r>')+para(run('SpaceA B　C D'))+para(
        '<w:r><w:t>HardA</w:t><w:noBreakHyphen/><w:t>B</w:t><w:softHyphen/><w:t>C</w:t><w:br/><w:t>LineDelta</w:t></w:r>')
    body+=para(run('RepeatEcho'))*2+para(run('BeforeTab'),'<w:r><w:tab/></w:r>',run('AfterTab'))
    body+='<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid>'
    for text,pr in [('CellOne',''),('RemovedRow736','<w:trPr><w:del w:id="5" w:author="Test"/></w:trPr>'),('CellTwo','')]:
        body+='<w:tr>'+pr+'<w:tc>'+para(run(text))+'</w:tc></w:tr>'
    body+='</w:tbl>'+para(run('EndZeta'))
    files['word/styles.xml']=files['word/styles.xml'].replace('</w:styles>','''<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="Heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
      <w:style w:type="character" w:styleId="WebPrivate"><w:name w:val="WebPrivate"/><w:rPr><w:webHidden/></w:rPr></w:style></w:styles>''')
    files['word/document.xml']=f'<w:document xmlns:w="{sample.W}"><w:body>{body}<w:sectPr/></w:body></w:document>'
    with ZipFile(path,'w') as z:
        for k,v in files.items():z.writestr(k,v)
if __name__=='__main__':make(Path(sys.argv[1]))
