from fontTools.ttLib import TTFont
from pathlib import Path
from struct import unpack
import logging
logging.disable(logging.CRITICAL)
n=bad=0
for d in ['/System/Library/Fonts','/Library/Fonts',Path.home()/'Library/Fonts']:
 for f in Path(d).rglob('*'):
  if f.suffix.lower() not in ['.ttf','.otf','.ttc','.otc']:continue
  with open(f,'rb') as h:
   head=h.read(12)
  for i in range(unpack('>I',head[8:])[0] if head[:4]==b'ttcf' else 1):
   try:
    with TTFont(f,fontNumber=i,lazy=True) as font:
     c=font.getBestCmap() or {}
     n+=1
     if 0x20000 in c or 0x2ebf0 in c:print(f.name,i,c.get(0x20000),c.get(0x2ebf0))
   except Exception:bad+=1
print(n,bad)
