"""Targeted before/after sample with compound script slots."""
from math_sample import make,ZipFile,M
import sys

def build(path):
    make(path)
    with ZipFile(path) as z:files={k:z.read(k) for k in z.namelist()}
    def el(k,v):return f'<m:{k}>{v}</m:{k}>'
    def t(v):return el('r',el('t',v))
    def pre(b,lo,hi):return el('sPre',el('sub',lo)+el('sup',hi)+el('e',b))
    def post(b):return el('sSubSup',el('e',b)+el('sub',t('i'))+el('sup',t('2')))
    def frac(k):return el('f',f'<m:fPr><m:type m:val="{k}"/></m:fPr>'+el('num',t('1'))+el('den',t('4')))
    x=t('x')
    cases=[frac('lin'),frac('skw'),pre(post(x),t('a'),t('b')),pre(x,t('i+1'),t('n')),pre(x,post(t('k')),t('n')),pre(x,t('i'),''),pre(x,'',t('n')),pre(t('A'),t('a'),t('b'))+t('+')+pre(t('B'),t('c'),t('d'))]
    xml=files['word/document.xml'].decode()
    body=''.join(f'<w:p><w:r><w:t>T{i}</w:t></w:r><m:oMath>{v}</m:oMath></w:p>' for i,v in enumerate(cases,1))
    files['word/document.xml']=(xml.split('<w:body>')[0]+'<w:body>'+body+'<w:sectPr/></w:body></w:document>').encode()
    with ZipFile(path,'w') as z:
        for k,v in files.items():z.writestr(k,v)
if __name__=='__main__':build(sys.argv[1])
