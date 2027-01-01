"""Typography v1, synthetic direct formatting only."""
from sample import make,W
from zipfile import ZipFile,ZipInfo
import sys
def run(t,r=''):
    return f'<w:r><w:rPr>{r}</w:rPr><w:t xml:space="preserve">{t}</w:t></w:r>'
def para(s,p=''):
    return f'<w:p><w:pPr>{p}</w:pPr>{s}</w:p>'
def ruby(t,a):
    return f'<w:r><w:ruby><w:rubyPr><w:rubyAlign w:val="center"/><w:hps w:val="12"/><w:hpsRaise w:val="24"/><w:hpsBaseText w:val="24"/><w:lid w:val="ja-JP"/></w:rubyPr><w:rt>{run(a)}</w:rt><w:rubyBase>{run(t)}</w:rubyBase></w:ruby></w:r>'
body=para(run('中文，','<w:lang w:val="en-US" w:eastAsia="zh-CN"/>')+run('Book 42','<w:lang w:val="en-US"/>')+run('《排版》测试。'*4),'<w:kinsoku/>')
body+=para(ruby('東京','とうきょう')+ruby('駅','えき'))
body+=para(run('مرحبا (123)، عالم','<w:rtl/><w:lang w:val="en-US" w:bidi="ar-SA"/>'),'<w:bidi/>')
body+=para(run('ID ')+run('שלום (45)','<w:rtl/><w:lang w:bidi="he-IL"/>')+run(' end'))
body+=para(run('重点','<w:spacing w:val="20"/><w:em w:val="dot"/>')+run('X')+run('2','<w:vertAlign w:val="superscript"/>')+run('i','<w:vertAlign w:val="subscript"/>'))
body+=para(run('TestLongLatin'*8))
body+='<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2200"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:textDirection w:val="tbRl"/></w:tcPr>'+para(run('繁體直書','<w:lang w:eastAsia="zh-TW"/>'))+'</w:tc></w:tr></w:tbl>'
path=sys.argv[1]
if '--upright' in sys.argv:
    body=body[body.index('<w:tbl>'):].replace('tbRl"', 'tbRlV"')
make(path)
with ZipFile(path) as z:
    parts={n:z.read(n) for n in z.namelist()}
parts['word/document.xml']=f'<w:document xmlns:w="{W}"><w:body>{body}<w:sectPr/></w:body></w:document>'
with ZipFile(path,'w') as z:
    for n,v in parts.items():
        z.writestr(ZipInfo(n),v)
