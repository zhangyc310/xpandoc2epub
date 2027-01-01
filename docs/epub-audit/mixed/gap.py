"""Synthetic broken relationship on the first picture. Never edit the Word fixture."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from lxml import etree as E

base = Path(__file__).parent
with ZipFile(base / "mix.docx") as z, ZipFile(
    base / "gap.docx", "x", ZIP_DEFLATED
) as out:
    r = E.fromstring(z.read("word/document.xml"))
    r.find(".//{*}Choice//{*}pic//{*}blip").set(
        "{" + r.nsmap["r"] + "}embed", "rMissing"
    )
    for name in z.namelist():
        out.writestr(
            name, E.tostring(r) if name == "word/document.xml" else z.read(name)
        )
