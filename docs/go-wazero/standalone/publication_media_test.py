"""Run against the publication oracle's DOCX and Go EPUB."""
import sys,zipfile,posixpath as path,xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as src,zipfile.ZipFile(sys.argv[2]) as book:
    rels={r.get('Id'):r.get('Target') for r in ET.fromstring(src.read('word/_rels/document.xml.rels'))}
    expected=[src.read('word/'+rels[next(iter(el.attrib.values()))]) for el in ET.fromstring(src.read('word/document.xml')).iterfind('.//{*}blip')]
    actual=[book.read(path.normpath(path.join(path.dirname(n),el.get('src')))) for n in book.namelist() if n.endswith('.xhtml') for el in ET.fromstring(book.read(n)).iterfind('.//{*}img')]
    assert len(expected)==3 and expected==actual
