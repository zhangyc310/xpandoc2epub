import sample,sys
from zipfile import ZipFile

def make(path):
    sample.make(path)
    with ZipFile(path) as z: files={n:z.read(n).decode() for n in z.namelist()}
    style='''<w:style w:type="table" w:styleId="Edges"><w:name w:val="Edges"/>
    <w:tblPr><w:tblCellMar><w:left w:w="140" w:type="dxa"/></w:tblCellMar></w:tblPr>
    <w:tblStylePr w:type="firstRow"><w:tcPr><w:shd w:val="clear" w:fill="CCFFDD"/><w:tcMar><w:top w:w="240" w:type="dxa"/></w:tcMar></w:tcPr></w:tblStylePr></w:style>'''
    files['word/styles.xml']=files['word/styles.xml'].replace('</w:styles>',style+'</w:styles>')
    def cell(t,p=''):
        return f'<w:tc><w:tcPr>{p}</w:tcPr><w:p><w:r><w:t>{t}</w:t></w:r></w:p></w:tc>'
    a=cell('Alpha','<w:tcBorders><w:right w:val="double" w:sz="12" w:color="0000FF"/></w:tcBorders>')
    b=cell('Beta','<w:tcBorders><w:left w:val="single" w:sz="24" w:color="FF0000"/></w:tcBorders><w:shd w:val="clear" w:fill="FFDDCC"/>')
    c=cell('Gamma','<w:vMerge w:val="restart"/>')
    e=cell('','<w:vMerge/><w:tcBorders><w:bottom w:val="single" w:sz="16" w:color="008800"/></w:tcBorders>')
    rows=''.join('<w:tr>'+s+'</w:tr>' for s in [a+b,c+cell('Delta'),e+cell('Echo')])
    files['word/document.xml']=f'''<w:document xmlns:w="{sample.W}"><w:body><w:tbl><w:tblPr><w:tblStyle w:val="Edges"/><w:tblBorders><w:insideH w:val="single" w:sz="8" w:color="777777"/></w:tblBorders><w:tblLook w:val="0020"/></w:tblPr><w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/></w:tblGrid>{rows}</w:tbl></w:body></w:document>'''
    with ZipFile(path,'w') as z:
        for n,s in files.items():z.writestr(n,s)

if __name__=='__main__':make(sys.argv[1])
