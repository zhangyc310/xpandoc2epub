"""Compare one shared physical edge per segment, including spans."""
import json,sys,csv,re
from collections import Counter
from pathlib import Path
from word import read

def compare(src,dst,samples=None):
    data=json.loads(src.read_text())
    counts=Counter()
    with dst.open('w') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow('sample engine table row col side word own other verdict'.split())
        for path in (sorted(Path('probe').glob('C??-*.docx')) if samples is None else samples):
            for i,t in enumerate(read(path)['tables']):
                for engine in ('js','go'):
                    table=data[path.stem+'-'+engine][i]
                    grid={}
                    for j,row in enumerate(t):
                        for c,g in zip((c for c in row['cells'] if c['rowspan']),table[j]):
                            for y in range(j,j+c['rowspan']):
                                for x in range(c['column'],c['column']+c['span']):grid[y,x]=(c,g)
                    for (y,x),(c,g) in grid.items():
                        for k,(side,dy,dx) in enumerate([('top',-1,0),('right',0,1),('bottom',1,0),('left',0,-1)]):
                            other=grid.get((y+dy,x+dx))
                            if other and (other[0] is c or dx+dy<0):continue
                            edge=next(e for e in c['edges'][side] if e['at']==[y,x])
                            rule=edge['winner']
                            if g['direction']=='rtl' and dx:k=(k+2)%4
                            own=g['border'][k]
                            opposite=other[1]['border'][(k+2)%4] if other else ''
                            drawn=[s for s in (own,opposite) if s and 'none' not in s]
                            if not rule or rule['val']=='nil':
                                verdict='extra' if drawn else 'clear'
                            else:
                                style={'single':'solid','double':'double'}.get(rule['val'],'?')
                                clr=rule.get('color','')
                                rgb='rgb(%d, %d, %d)'%tuple(bytes.fromhex(clr)) if re.fullmatch('[0-9a-fA-F]{6}',clr) else ''
                                verdict='missing' if not drawn else 'style' if not any(style in s for s in drawn) else 'color' if rgb and not any(rgb in s for s in drawn) else 'present'
                            counts[engine,verdict]+=1
                            w.writerow([path.stem,engine,i,y,x,side,json.dumps(rule),own,opposite,verdict])
    print(counts)
if __name__=='__main__':compare(*map(Path,sys.argv[1:]))
