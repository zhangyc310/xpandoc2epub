from pathlib import Path
from zipfile import ZipFile
import sys
from lxml import etree as E

for engine in ["js", "go"]:
    for key in ["word", "structures"]:
        with ZipFile(Path(sys.argv[1]) / (key + "-" + engine + ".epub")) as z:
            opf = E.fromstring(
                z.read(next(n for n in z.namelist() if n.endswith(".opf")))
            )
            pairs = [(n.get("property"), n.text) for n in opf.iter("{*}meta")]
            assert ("schema:accessibilityHazard", "unknown") in pairs
            assert not any(
                k in ["schema:accessModeSufficient", "dcterms:conformsTo"]
                or v == "alternativeText"
                for k, v in pairs
            )
            assert (
                ("schema:accessMode", "visual")
                if key == "word"
                else ("schema:accessibilityFeature", "MathML")
            ) in pairs
