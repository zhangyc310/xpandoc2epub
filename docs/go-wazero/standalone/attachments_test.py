"""Run after bash build.sh, using only the embedded engine at conversion time."""
from pathlib import Path
import xml.etree.ElementTree as ET
import os, subprocess, tempfile, zipfile

here = Path(__file__).resolve().parent
doc = here.parents[2]/'tests/fixtures/CAP-02/direct-font-color-size.docx'

def run(*args, fail=False):
    out = work/'out.epub'
    out.write_bytes(b'prior')
    p = subprocess.run([here/'xpandoc', doc, '-o', out, *args],
                       env={**os.environ, 'PATH':''},capture_output=True,timeout=180)
    if fail:
        assert p.returncode and out.read_bytes()==b'prior'
        return p.stderr
    assert not p.returncode, p.stderr[:600]
    with zipfile.ZipFile(out) as book:
        return {name:book.read(name) for name in book.namelist()}

with tempfile.TemporaryDirectory() as tmp:
    work=Path(tmp)
    a,b=work/'a.lua',work/'b.lua'
    a.write_text('function Pandoc(d) assert(not io.open("normalized.json")); d.blocks:insert(pandoc.Para("LUAONE")); return d end')
    b.write_text('function Str(s) if s.text=="LUAONE" then return pandoc.Str("LUATWO") end end')
    book=run('--user-lua',a,'--user-lua='+str(b))
    assert b'LUATWO' in b''.join(book.values())
    b.write_text('error("expected failure")')
    assert b'USER_LUA_FAILED' in run('--user-lua',b,fail=True)
    print('ordered Lua and failure isolation OK')
    import struct, zlib
    def chunk(kind,data):
        return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
    png=(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',64,96,8,2,0,0,0))
         +chunk(b'IDAT',zlib.compress((b'\0'+b'\x10\x70\x90'*64)*96))+chunk(b'IEND',b''))
    cover=work/'custom.png'
    cover.write_bytes(png)
    book=run('--cover',cover)
    opf=next(k for k in book if k.endswith('.opf'))
    item=ET.fromstring(book[opf]).find(".//{*}item[@properties='cover-image']")
    assert book[str(Path(opf).parent/item.attrib['href'])]==png
    assert any(k.endswith('cover.xhtml') for k in book)
    cover.write_bytes(png[:32])
    assert b'COVER_INVALID' in run('--cover',cover,fail=True)
    print('cover packaging and invalid input OK')
