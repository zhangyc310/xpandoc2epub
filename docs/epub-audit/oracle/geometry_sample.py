"""Program-only derivatives of frozen Word specimens."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from lxml import etree as E
from PIL import Image, ImageDraw
from io import BytesIO
import sys

base = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
for name, parent in [("ports", "relations/graph"), ("tiles", "mixed/mix")]:
    with ZipFile(base / (parent + ".docx")) as src, ZipFile(
        out / (name + ".docx"), "x", ZIP_DEFLATED
    ) as dest:
        for key in sorted(src.namelist()):
            data = src.read(key)
            if name == "tiles" and key.startswith("word/media/image"):
                im = Image.new("RGB", (400, 400), (95, 120, 145))
                draw = ImageDraw.Draw(im)
                for x, y, c in [
                    (100, 40, "red"),
                    (352, 40, "lime"),
                    (352, 340, "blue"),
                    (100, 340, "yellow"),
                ]:
                    x1, x2 = sorted((x, int(x * 0.65 + 226 * 0.35)))
                    y1, y2 = sorted((y, int(y * 0.65 + 190 * 0.35)))
                    draw.rectangle((x1, y1, x2, y2), fill=c)
                buf = BytesIO()
                im.save(buf, "PNG")
                data = buf.getvalue()
            if name == "ports":
                if key == "word/diagrams/drawing1.xml":
                    continue
                if key in (
                    "word/document.xml",
                    "word/diagrams/data1.xml",
                    "word/_rels/document.xml.rels",
                    "[Content_Types].xml",
                ):
                    root = E.fromstring(data)
                    for el in list(root.iter()):
                        if (
                            "drawing1.xml"
                            in (el.get("Target", "") + el.get("PartName", ""))
                            or E.QName(el).localname == "dataModelExt"
                        ):
                            el.getparent().remove(el)
                    if key == "word/document.xml":
                        canvas = root.find(".//{*}wpc")
                        shapes = {
                            s.find("{*}cNvPr").get("id"): s
                            for s in canvas.findall("{*}wsp")
                        }
                        for i, p in [
                            ("110", "curvedConnector2"),
                            ("111", "bentConnector2"),
                        ]:
                            shapes[i].find(".//{*}prstGeom").set("prst", p)
                        s = shapes["102"]
                        s.find("{*}cNvPr").set("name", "复核")
                        s.find(".//{*}t").text = "复核"
                        group = E.fromstring(
                            b'<wpg:wgp xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><wpg:cNvPr id="200" name="Group"/><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="200000" y="1150000"/><a:ext cx="1100000" cy="700000"/><a:chOff x="100000" y="100000"/><a:chExt cx="1100000" cy="700000"/></a:xfrm></wpg:grpSpPr></wpg:wgp>'
                        )
                        s.addprevious(group)
                        group.append(s)
                        s.find(".//{*}off").attrib.update(
                            {"x": "100000", "y": "100000"}
                        )
                    data = E.tostring(root)
            dest.writestr(ZipInfo(key), data, compress_type=ZIP_DEFLATED)
