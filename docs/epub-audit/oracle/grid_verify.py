"""Fail on unreviewed cell, edge, structural interval or native math drift."""
import csv,sys
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from integrity import publication
from structure import ledger
from grid_report import report
from grid_edges import compare

def verify_cells(root,samples=None):
    directory=root/'grid'
    directory.mkdir(exist_ok=True)
    data=root/'cells.json'
    report(data,directory/'cells.csv',samples)
    compare(data,directory/'edges.csv',samples)
    def rows(name):
        with (directory/name).open() as f:return list(csv.DictReader(f))
    cells=rows('cells.csv')
    edges=rows('edges.csv')
    return cells,edges

def verify(root):
    directory=root/'grid'
    cells,edges=verify_cells(root)
    ledger(root,directory/'current.csv')
    assert len(cells)==1032 and all(not c['flags'] for c in cells)
    assert len(edges)==2654 and all(e['verdict'] in ('present','clear') for e in edges)
    assert (directory/'current.csv').read_bytes()==(Path(__file__).resolve().parents[1]/'math/mtef/current.csv').read_bytes()
    with (directory/'math.csv').open('w') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(['source','omml','js','go'])
        for path in sorted([*Path('tests/fixtures').glob('*/*.docx'),*Path('probe').glob('C??-*.docx')]):
            with ZipFile(path) as z:
                n=len(ET.fromstring(z.read('word/document.xml')).findall('.//{http://schemas.openxmlformats.org/officeDocument/2006/math}oMath'))
            if not n:continue
            key='batch/'+path.parent.name+'-' if path.parts[0]=='tests' else 'final/'
            counts=[]
            for engine in ('js','go'):
                pages,parts,_=publication(root/(key+path.stem+'-'+engine+'.epub'))
                counts.append(sum(len(ET.fromstring(parts[file][0]).findall('.//{http://www.w3.org/1998/Math/MathML}math')) for file,_ in pages))
            w.writerow([path,n,*counts])
            assert counts==[n,n],(path,n,counts)
if __name__=='__main__':verify(Path(sys.argv[1]))
