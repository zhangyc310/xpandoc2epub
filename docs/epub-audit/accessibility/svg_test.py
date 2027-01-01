from pathlib import Path
from zipfile import ZipFile
from lxml import etree as E
import sys

for engine in ["js", "go"]:
    with ZipFile(Path(sys.argv[1]) / ("svg-" + engine + ".epub")) as z:
        images = [
            e
            for f in z.namelist()
            if f.endswith(".xhtml")
            for e in E.fromstring(z.read(f)).iter("{*}img")
        ]
        assert len(images) == 6
        assert sorted(e.get("alt") for e in images) == sorted(
            ["作者标注的蓝色矩形", "色卡 — 蓝色矩形", "蓝色方块", "图片（原稿未提供替代文字）", "脚注色块", "尾注色块"]
        )
        assert sum(e.get("src").endswith(".svg") for e in images) == 4
