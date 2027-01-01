import sample,sys,io,subprocess as sp,hashlib,json
from pathlib import Path
from zipfile import ZipFile
from PIL import Image
out=Path(sys.argv[1])
out.mkdir(parents=True)
def png(color):
    b=io.BytesIO()
    Image.new('RGB',(96,128),color).save(b,'PNG')
    return b.getvalue()
(out/'封面.png').write_bytes(png('purple'))
def generate(name):
    p=out/(name+'.docx')
    sample.make(p)
    with ZipFile(p) as z: f={k:z.read(k).decode() for k in z.namelist()}
    f['[Content_Types].xml']=f['[Content_Types].xml'].replace('</Types>','<Default Extension="png" ContentType="image/png"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>')
    f['_rels/.rels']=f['_rels/.rels'].replace('</Relationships>','<Relationship Id="c" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>')
    fields=dict(title='海岸 Atlas',creator='Lin; Kim',language='fr-CA',identifier='urn:example:book12',subject='Coast',description='Sea &amp; land')
    f['docProps/core.xml']='''<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'''+''.join(f'<dc:{k}>{v if name!="empty" else " "}</dc:{k}>' for k,v in fields.items())+'''<cp:lastModifiedBy>PrivateUser123</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">2022-01-02T00:00:00Z</dcterms:created></cp:coreProperties>'''
    body='<w:p><w:bookmarkStart w:id="1" w:name="Dest"/><w:r><w:t>Bonjour</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p><w:p><w:r><w:rPr><w:lang w:val="ja-JP"/></w:rPr><w:t>日本語</w:t></w:r></w:p>'
    for i,k in enumerate('aba',1):
        if i<3:
            f['word/'+k+'/same.png']=png('red' if k=='a' else 'blue')
            rel='word/_rels/document.xml.rels'
            f[rel]=f[rel].replace('</Relationships>',f'<Relationship Id="{k}" Type="{sample.R}/image" Target="{k}/same.png"/></Relationships>')
        body+=f'''<w:p><w:r><w:drawing><wp:inline><wp:extent cx="457200" cy="609600"/><wp:docPr id="{i}" name="Pic{i}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="{i}" name="Pic{i}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{k}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="457200" cy="609600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'''
    body+='<w:p><w:hyperlink w:anchor="Dest"><w:r><w:t>Retour</w:t></w:r></w:hyperlink></w:p>'
    f['word/document.xml']=f'<w:document xmlns:w="{sample.W}" xmlns:r="{sample.R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>{body}<w:sectPr/></w:body></w:document>'
    with ZipFile(p,'w') as z:
        for k,v in f.items(): z.writestr(k,v)
    return p
import shutil
def fixture(name):
    old=out.parent/'before'/(name+'.docx')
    if old.exists():
        return Path(shutil.copy(old,out))
    return generate(name)
src=fixture('海岸')
sp.run(['python3','docs/epub-audit/check.py',out,src,fixture('empty')],check=True)
import os
jar=Path(os.getenv('EPUBCHECK_JAR',Path.home()/'.local/share/xpandoc/epubcheck-5.3.0/epubcheck.jar'))
for engine,cmd in [('js',['node','docx-js/packages/sdk/bin/docx-js.mjs','--title','Override','--author','Sam','--language','de']),('go',['docs/go-wazero/standalone/xpandoc','-M','title=Override','-M','author=Sam','-M','lang=de'])]:
    book=out/f'override-{engine}.epub'
    args=['--cover',out/'封面.png',src,'-o',book]
    sp.run(cmd+args if engine=='js' else cmd[:1]+args+['--']+cmd[1:],check=True)
    sp.run(['java','-jar',jar,book,'--json',book.with_suffix('.json')],check=True)
