"""Synthetic native expressions with unambiguous text anchors."""
import sample,sys
from zipfile import ZipFile
M='http://schemas.openxmlformats.org/officeDocument/2006/math'

def make(path):
    sample.make(path)
    with ZipFile(path) as z:files={k:z.read(k) for k in z.namelist()}
    def run(s):return f'<m:r><m:t>{s}</m:t></m:r>'
    def slot(k,s):return f'<m:{k}>{run(s)}</m:{k}>'
    def op(k,s):return f'<m:{k}>{s}</m:{k}>'
    a,b=slot('e','x'),slot('e','y')
    sub,sup=slot('sub','i'),slot('sup','n')
    frac=op('f',slot('num','a')+slot('den','b'))
    expressions=[frac,op('f',slot('num','b')+slot('den','a')),frac,
        op('sPre',sub+sup+a),op('sSubSup',a+sub+sup),
        op('rad',slot('deg','3')+a),
        op('nary','<m:naryPr><m:chr m:val="∫"/><m:limLoc m:val="undOvr"/></m:naryPr>'+sub+sup+a),
        op('nary','<m:naryPr><m:chr m:val="∑"/><m:limLoc m:val="subSup"/></m:naryPr>'+sub+sup+b),
        op('d','<m:dPr><m:begChr m:val="["/><m:sepChr m:val=";"/><m:endChr m:val="]"/></m:dPr>'+a+b),
        op('m',op('mr',a+'<m:e/>')+op('mr',b+a)),
        op('func',slot('fName','sin')+op('e',op('d',a))),op('limUpp',a+slot('lim','k')),
        op('bar','<m:barPr><m:pos m:val="bot"/></m:barPr>'+a)]
    body=''.join(f'<w:p><w:r><w:t>Q{i:02}</w:t></w:r><m:oMath>{f}</m:oMath><w:r><w:t>Z{i:02}</w:t></w:r></w:p>' for i,f in enumerate(expressions,1))
    files['word/document.xml']=f'<w:document xmlns:w="{sample.W}" xmlns:m="{M}"><w:body>{body}<w:sectPr/></w:body></w:document>'
    with ZipFile(path,'w') as z:
        for k,v in files.items():z.writestr(k,v)
if __name__=='__main__':make(sys.argv[1])
