"""Inert OPC fixture. No executable payload or live URL."""
from zipfile import ZipFile
from PIL import Image, ImageDraw
from io import BytesIO
import sys

with ZipFile("sites-docx/tests/fixtures/legacy-math/fallbacks.docx") as src:
    types = src.read("[Content_Types].xml").decode()
    root = src.read("_rels/.rels")
    header = src.read("word/document.xml").decode().split("<w:body>")[0]
parts = {
    "_rels/.rels": root,
    "[Content_Types].xml": types.replace(
        "</Types>", '<Default Extension="png" ContentType="image/png"/></Types>'
    ),
}
rels = [
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
]


def link(key, kind, target, mode="Internal"):
    rels.append(
        f'<Relationship Id="{key}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" Target="{target}" TargetMode="{mode}"/>'
    )


for key, size, color in [("wide", (480, 160), "navy"), ("tall", (160, 480), "green")]:
    im = Image.new("RGB", size, color)
    draw = ImageDraw.Draw(im)
    draw.polygon([(10, 10), (90, 10), (10, 90)], "white")
    buf = BytesIO()
    im.save(buf, "PNG")
    parts["word/media/" + key + ".png"] = buf.getvalue()
    link(key, "image", "media/" + key + ".png")
for key in ["one", "two", "lost"]:
    link(key, "oleObject", "embeddings/" + key + ".bin")
    parts["word/embeddings/" + key + ".bin"] = b"corrupt-" + key.encode()
link("remote", "oleObject", "https://example.invalid/no-cache", "External")


def obj(i, key, pic):
    shape = ""
    if pic:
        dim = "180pt;height:60pt" if pic == "wide" else "60pt;height:180pt"
        shape = f'<v:shape id="s{i}" style="width:{dim}"><v:imagedata r:id="{pic}"/></v:shape>'
    mode = "Link" if key == "remote" else "Embed"
    return f'<w:object>{shape}<o:OLEObject Type="{mode}" ProgID="Excel.Sheet.8" ShapeID="s{i}" r:id="{key}"/></w:object>'


body = []
for i, (key, pic) in enumerate(
    [
        ("one", "wide"),
        ("two", "tall"),
        ("one", "wide"),
        ("two", "wide"),
        ("lost", None),
        ("remote", None),
        ("one", "wide"),
    ]
):
    content = obj(i, key, pic)
    if i == 6:
        content = f'<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:future="urn:test:unsupported"><mc:Choice Requires="future">{obj(99,key,"tall")}</mc:Choice><mc:Fallback>{content}</mc:Fallback></mc:AlternateContent>'
    body.append(f"<w:p><w:r><w:t>O{i}A</w:t>{content}<w:t>O{i}Z</w:t></w:r></w:p>")
parts["word/document.xml"] = (
    header + "<w:body>" + "".join(body) + "</w:body></w:document>"
)
parts["word/_rels/document.xml.rels"] = "".join(rels) + "</Relationships>"
with ZipFile(sys.argv[1], "x") as z:
    for path, data in parts.items():
        z.writestr(path, data)
