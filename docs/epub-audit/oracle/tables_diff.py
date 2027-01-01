"""Diff archived chapter markup, styles and equal-size Chrome captures."""
from pathlib import Path
from difflib import unified_diff
from PIL import Image,ImageChops
import csv,sys

root=Path(sys.argv[1])
def lines(p):return p.read_text().replace('><','>\n<').splitlines(True)
with (root/'screens.csv').open('w') as f,(root/'changes.diff').open('w') as diff:
    w=csv.writer(f,lineterminator='\n')
    w.writerow(['from','to','screen','changed_pixels','bbox'])
    for a,b in [('before','scroll'),('scroll','after'),('before','after')]:
        for p in sorted((root/a).glob('*.png')):
            x,y=Image.open(p).convert('RGB'),Image.open(root/b/p.name).convert('RGB')
            assert x.size==y.size
            d=ImageChops.difference(x,y)
            w.writerow([a,b,p.name,sum(px!=(0,0,0) for px in d.getdata()),d.getbbox()])
        for p in sorted((root/a).rglob('*')):
            if p.name!='ch001.xhtml' and p.suffix!='.css':continue
            q=root/b/p.relative_to(root/a)
            diff.writelines(unified_diff(lines(p),lines(q),str(p.relative_to(root)),str(q.relative_to(root))))
