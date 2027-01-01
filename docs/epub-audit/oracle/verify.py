"""Require a separate, clean EPUBCheck report for each expected file."""
import csv
import hashlib
import json
from pathlib import Path
import sys

main,batch=map(Path,sys.argv[1:3])
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

summary=json.loads((main/'summary.json').read_text())
if summary['go']!=sha(Path('docs/go-wazero/standalone/xpandoc')):
    raise SystemExit('Executable drift')
results={}
for row in summary['results']:
    name=row['sample']+'-'+row['engine']
    if row['exit'] or row['counts']:raise SystemExit(name)
    results[name]=(main,row['inputSha256'],row['epubSha256'])
for p in Path('tests/fixtures').glob('*/*.docx'):
    for engine in ('js','go'):
        name=p.parent.name+'-'+p.stem+'-'+engine
        results[name]=(batch,sha(p),None)
if len(results)!=262:raise SystemExit('Fixture inventory changed, review before updating baseline')
rows=[]
for name,(folder,source,expected) in sorted(results.items()):
    path=folder/(name+'.epub')
    digest=sha(path)
    if expected and expected!=digest:raise SystemExit(name)
    report=folder/(name+('.epub.json' if folder==batch else '.json'))
    if json.loads(report.read_text())['messages']:raise SystemExit(name)
    rows.append([name,source,digest,0])
with (main/'checks.csv').open('w') as f:
    csv.writer(f,lineterminator='\n').writerows([['book','sourceSha256','epubSha256','messages'],*rows])
print(len(rows),'clean reports')
