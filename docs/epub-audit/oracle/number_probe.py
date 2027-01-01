"""Regression gate for the two CLI outputs, including cancellation."""
import sys
from pathlib import Path
from number_report import compare,save
from integrity import publication,ET,clean,visible

def probe(root,phase):
    records=[]
    for engine in ('js','go'):
        epub=root/phase/('Numbers-'+engine+'.epub')
        rows=list(compare(root/'Numbers.docx',epub))
        pages,parts,_=publication(epub)
        cancel=[]
        for file,_ in pages:
            tree=ET.fromstring(parts[file][0])
            parents={c:n for n in tree.iter() for c in n}
            for p in tree.findall('.//{*}p'):
                if not clean(visible(p)).endswith('Mike'):continue
                inside=False
                node=p
                while node in parents:
                    node=parents[node]
                    inside |= node.tag.endswith('}li')
                cancel.append(inside or clean(visible(p))!='Mike')
        rows.append(dict(book=epub.stem,p=13,text='Mike',numId='0',status='ok' if cancel==[False] else 'cancel'))
        records.extend(rows)
    save(root/(phase+'.csv'),records)
    if phase!='before':assert len(records)==26 and all(r['status']=='ok' for r in records)
if __name__=='__main__':probe(Path(sys.argv[1]),sys.argv[2])
