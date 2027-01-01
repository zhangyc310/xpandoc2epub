"""Move the following prose into each floating image's anchor paragraph."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from lxml import etree as E

here = Path(__file__).parent
with ZipFile(here.parent / "float.docx") as z, ZipFile(
    here / "wrap.docx", "x", ZIP_DEFLATED
) as out:
    root = E.fromstring(z.read("word/document.xml"))
    for anchor in root.iter("{*}anchor"):
        p = next(anchor.iterancestors("{*}p"))
        following = p.getnext()
        assert "正文环绕检查" in "".join(following.itertext())
        for run in following.findall("{*}r"):
            p.append(run)
        following.getparent().remove(following)
    for n in z.namelist():
        out.writestr(n, E.tostring(root) if n == "word/document.xml" else z.read(n))
