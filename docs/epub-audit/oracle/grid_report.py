import json,csv,sys,re
from collections import Counter
from pathlib import Path
from word import read

def report(input_path,output,samples=None):
    data=json.loads(input_path.read_text())
    counts=Counter()
    with output.open('w') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow('sample engine table row col span rowspan fill padding edges rendered flags'.split())
        for path in (sorted(Path('probe').glob('C??-*.docx')) if samples is None else samples):
            tables=read(path)['tables']
            for engine in ('js','go'):
                rendered=data[path.stem+'-'+engine]
                assert len(rendered)==len(tables),(path,engine,len(rendered),len(tables))
                for i,t in enumerate(tables):
                    assert len(rendered[i])==len(t)
                    for j,row in enumerate(t):
                        live=[c for c in row['cells'] if c['rowspan']]
                        got=rendered[i][j]
                        assert len(live)==len(got),(path,engine,i,j,len(live),len(got))
                        for c,g in zip(live,got):
                            flags=[]
                            if (c['span'],c['rowspan'])!=(g['span'],g['rowspan']):flags.append('span')
                            fill=c['effective'].get('shd',{})
                            rgb=fill.get('fill','')
                            if re.fullmatch('[0-9a-fA-F]{6}',rgb) and fill.get('val') in ('clear',None):
                                if 'rgb(%d, %d, %d)'%tuple(bytes.fromhex(rgb))!=g['fill']:flags.append('fill')
                            elif fill.get('val')=='pct25':
                                channels=tuple((a+3*b+2)//4 for a,b in zip(bytes.fromhex(fill['color']),bytes.fromhex(rgb)))
                                if 'rgb(%d, %d, %d)'%channels!=g['fill']:flags.append('blend')
                            elif fill.get('val')=='horzStripe':
                                if 'rgb(%d, %d, %d)'%tuple(bytes.fromhex(rgb))!=g['fill']:flags.append('fill')
                                if 'repeating-linear-gradient' not in g['pattern'] or 'rgb(%d, %d, %d)'%tuple(bytes.fromhex(fill['color'])) not in g['pattern']:flags.append('stripe')
                            elif fill:flags.append('pattern-review')
                            pad=[]
                            edges={}
                            for k,side in enumerate(('top','right','bottom','left')):
                                margin=c['effective'].get('margin.'+side,{})
                                value=int(margin['w']) if margin.get('type')=='dxa' else None
                                pad.append(value)
                                if value is not None and abs(g['padding'][k]-value/15)>.05:flags.append('pad-'+side)
                                edges[side]=[e['winner'] for e in c['edges'][side]]
                            counts.update(flags or ['matched'])
                            w.writerow([path.stem,engine,i,j,c['column'],c['span'],c['rowspan'],json.dumps(fill),pad,json.dumps(edges,separators=(',',':')),json.dumps(g),','.join(flags)])
    print(counts)
if __name__=='__main__':report(*map(Path,sys.argv[1:]))
