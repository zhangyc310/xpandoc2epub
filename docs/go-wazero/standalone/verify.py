"""Offline end-to-end acceptance of the standalone executable, with an empty PATH."""
import collections
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
import zlib

here = Path(__file__).resolve().parent
root = here.parents[2]
fixtures = root/'sites-docx/tests/fixtures'
results = {}
tmp = tempfile.TemporaryDirectory()
work = Path(tmp.name)
exe = work/'xpandoc'
shutil.copy2(here/'xpandoc', exe)


def run(key, source, *opts, expect=0, ext='epub'):
    report = work/key
    dest = report/('book.'+ext)
    report.mkdir()
    if expect:
        dest.write_bytes(b'prior')
    r = subprocess.run([exe, source, '-o', dest, '--report', report/'bundle', *opts],
                       cwd=work, env={**os.environ, 'PATH': ''}, capture_output=True, timeout=200)
    assert r.returncode == expect, (key, r.returncode, r.stderr.decode()[-800:])
    row = results[key] = {'exit': expect}
    print(key, expect, flush=True)
    diag = report/'bundle/diagnostics.json'
    if expect:
        assert dest.read_bytes() == b'prior'
        if diag.exists():
            assert not json.loads(diag.read_text())['ok']
        return
    d = json.loads(diag.read_text())
    assert d['ok']
    events = d['events']
    row['events'] = dict(collections.Counter(e['code'] for e in events))
    if ext != 'epub':
        assert dest.stat().st_size
        return dest.read_bytes()
    with zipfile.ZipFile(dest) as z:
        assert z.testzip() is None and z.read('mimetype') == b'application/epub+zip'
        book = {n: z.read(n) for n in z.namelist()}
    for n,data in book.items():
        if n.endswith(('.xhtml','.opf','.ncx','.xml','.svg')):
            ET.fromstring(data)
    html = b'\n'.join(data for n,data in book.items() if n.endswith('.xhtml'))
    return book,html,events


def make(name,body,parts=None):
    parts = parts or {}
    p = work/(name+'.docx')
    with zipfile.ZipFile(p,'w',zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>'+body+'</w:body></w:document>')
        for n,v in parts.items():
            z.writestr(n,v)
    return p


math = fixtures/'legacy-math'
for key,expected in [('structures',(27,0,0)),('extensions',(15,0,0)),('public-samples',(37,0,0)),
                     ('fallbacks',(0,9,2)),('extensions-invalid',(0,0,5))]:
    book, html, events = run(key,math/(key+'.docx'))
    stats = next(e for e in events if e['code']=='FORMULA_STATISTICS')
    results[key]['formula'] = stats
    assert (stats['converted'],stats['preview'],stats['failed']) == expected,stats
    if key=='fallbacks':
        renderers=collections.Counter(e['rendering'].get('renderer') for e in events if e['code']=='MATH_PREVIEW_FALLBACK')
        assert sorted(renderers.values())==[1,8] and b'.svg' in html
        results[key]['renderers']=dict(renderers)
run('strict',math/'fallbacks.docx','--strict',expect=5)
assert (work/'strict/bundle/diagnostics.json').exists()
for key in ('zotero','mendeley'):
    _, html, _ = run(key,fixtures/(key+'_citations.docx'),'--citeproc')
    assert b'csl-entry' in html
cite = make('external','<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_ITEM CSL_CITATION {"citationID":"c1","properties":{"formattedCitation":"OLD","plainCitation":"OLD"},"citationItems":[{"id":"ref1"}],"schema":"https://github.com/citation-style-language/schema/raw/master/csl-citation.json"}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>OLD</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>')
style = work/'number.csl'
style.write_text('<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0"><info><title>Number</title><id>http://example.invalid/test</id></info><citation><layout prefix="[" suffix="]"><text variable="citation-number"/></layout></citation><bibliography><layout><text variable="title"/></layout></bibliography></style>')
for suffix in ('bib','bibtex','biblatex','json'):
    ref = work/('refs.'+suffix)
    ref.write_text('[{"id":"ref1","type":"book","title":"External Book"}]' if suffix=='json' else '@book{ref1,title={External Book},author={Zhang, Qing},year={2024}}')
    _,html,_=run(suffix,cite,'--bibliography',ref,'--csl',style)
    assert b'[1]' in html and b'external book' in html.lower() and b'OLD' not in html
run('duplicate',cite,'--bibliography',ref,'--bibliography',ref,expect=5)
run('missing',cite,'--citeproc',expect=5)
run('bad-style',cite,'--bibliography',ref,'--csl',ref,expect=5)
run('unsafe',make('unsafe','',{'../bad':'x'}),expect=4)
run('bad-flag',cite,'--docx-size-mode=no',expect=2)
run('bad-engine',cite,'--wasm',ref,expect=3)
run('no-preserve',cite,'--no-preserve')
run('json-output',cite,'--profile=web',ext='json')
run('html-output',cite,'--profile=academic','--docx-size-mode=absolute','--docx-color=false',ext='html')

def chunk(name,data):
    return struct.pack('>I',len(data))+name+data+struct.pack('>I',zlib.crc32(name+data))


def media_case():
    # Build an opaque RGB PNG above the website's size threshold without external dependencies.
    png = b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',3000,160,8,2,0,0,0))
    png += chunk(b'IDAT',zlib.compress((b'\x00'+b'\x33\x66\x99'*3000)*160,0))+chunk(b'IEND',b'')
    font=(fixtures/'LiberationSans-Regular.ttf').read_bytes()
    key=bytes.fromhex('ffeeddccbbaa99887766554433221100')
    parts={
      'word/media/sample.png':png,
      'word/_rels/document.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="image1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/sample.png"/></Relationships>',
      'word/fontTable.xml':'<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:font w:name="Liberation Sans"><w:embedRegular r:id="font1" w:fontKey="{00112233-4455-6677-8899-AABBCCDDEEFF}"/></w:font></w:fonts>',
      'word/_rels/fontTable.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="font1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.odttf"/></Relationships>',
      'word/fonts/font1.odttf':bytes(x^key[i%16] for i,x in enumerate(font[:32]))+font[32:]
    }
    body='''<w:p><w:r><w:rPr><w:rFonts w:ascii="Liberation Sans"/></w:rPr><w:t>Font</w:t></w:r></w:p>
    <w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="5486400" cy="292608"/><wp:docPr id="1" name="Image"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="sample.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="image1"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5486400" cy="292608"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'''
    data,html,events=run('media',make('media-doc',body,parts),'--compress-images','--embed-fonts')
    assert b'fonts.css' in html and b'.jpg' in html and 'META-INF/encryption.xml' in data
    assert any(n.endswith('.ttf') and len(v)==len(font) for n,v in data.items())
    assert 'FONT_EMBED_SKIPPED' not in results['media']['events']
    image=next(e for e in events if e['code']=='IMAGE_COMPRESSED')
    assert image['width']==2560 and image['saved']>0
    results['media']['image']=image
    parts['word/fonts/font1.odttf']=b'bad'
    book,_,_=run('invalid-font',make('badfont',body,parts),'--embed-fonts')
    assert not any(n.endswith('.ttf') for n in book) and 'FONT_INVALID' in results['invalid-font']['events']
    run('strict-font',work/'badfont.docx','--embed-fonts','--strict',expect=5)


media_case()
with (work/'big.docx').open('wb') as f:
    f.truncate(100*1024*1024+1)
run('budget',work/'big.docx',expect=7)
(here/'results.json').write_text(json.dumps({'binary':hashlib.sha256(exe.read_bytes()).hexdigest(),'tests':results},indent=2)+'\n')
