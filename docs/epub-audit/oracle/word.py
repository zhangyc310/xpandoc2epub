"""Read transitional WordprocessingML directly. No engine, CSS or conversion dependencies."""
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from collections import Counter
from zipfile import ZipFile
from table import active_conditions, cell_properties, finish_grid

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
SLOTS = ('ascii','hAnsi','eastAsia','cs')
TOGGLES = ('b','i','vanish','strike','caps','smallCaps')

def attr(node, key='val'):
    return node.get(W+key) if node is not None else None

def on(value):
    return value not in ('false','0','off')

def read(path, body=None):
    with ZipFile(path) as z:
        def part(name):
            return ET.fromstring(z.read(name)) if name in z.namelist() else ET.Element('empty')
        styles = part('word/styles.xml')
        theme = part('word/theme/theme1.xml')
        if body is None:body = part('word/document.xml').find(W+'body')
        notes={}
        for kind in ('footnote','endnote'):
            for item in part('word/'+kind+'s.xml').findall(W+kind):
                notes[kind+':'+str(attr(item,'id'))]=''.join(t.text or '' for t in item.iter(W+'t'))
    by_id = {attr(s,'styleId'):s for s in styles.findall(W+'style')}
    default = next((k for k,s in by_id.items() if attr(s,'type')=='paragraph'
                    and attr(s,'default') and on(attr(s,'default'))),None)
    dd = styles.find(W+'docDefaults')
    warnings, runs, tables, drawings = [], [], [], []
    parent = {child:e for e in body.iter() for child in e}
    def ancestors(e):
        while e in parent:
            e = parent[e]
            yield e
    def chain(key,kind):
        seen=[]
        while key:
            s=by_id.get(key)
            if key in seen or s is None or attr(s,'type')!=kind:
                warnings.append([kind,key,'cycle' if key in seen else 'missing/type'])
                break
            seen.append(key)
            key=attr(s.find(W+'basedOn'))
        return [(kind+':'+k,by_id[k]) for k in reversed(seen)]
    def font(token):
        family='major' if token.startswith('major') else 'minor'
        script='ea' if token.endswith('EastAsia') else 'cs' if token.endswith('Bidi') else 'latin'
        el=theme.find('.//'+A+family+'Font/'+A+script)
        return el.get('typeface') if el is not None else None
    def deleted(el):
        return any(e.tag in (W+'del',W+'moveFrom') or
                   (e.tag==W+'tr' and e.find(W+'trPr/'+W+'del') is not None)
                   for e in ancestors(el))
    references=[]
    for e in body.iter():
        for kind in ('footnote','endnote'):
            if e.tag==W+kind+'Reference' and not deleted(e):
                key=kind+':'+str(attr(e,'id'))
                references.append([key,notes.get(key)])
    forms=[]
    for ff in body.iter(W+'ffData'):
        if deleted(ff): continue
        box=ff.find(W+'checkBox')
        menu=ff.find(W+'ddList')
        val=attr(ff.find(W+'textInput/'+W+'default'))
        if box is not None:
            mark=box.find(W+'checked')
            if mark is None: mark=box.find(W+'default')
            val='☒' if mark is not None and on(attr(mark)) else '☐'
        if menu is not None:
            index=attr(menu.find(W+'result')) or attr(menu.find(W+'default')) or '0'
            choices=menu.findall(W+'listEntry')
            val=attr(choices[int(index)]) if index.isdigit() and int(index)<len(choices) else None
        forms.append([attr(ff.find(W+'name')),val])
    def children(container,tag):
        # Repeating-section controls can wrap rows or cells. Never flatten a nested table.
        for child in container:
            if child.tag==W+tag: yield child
            elif child.tag in (W+'sdt',W+'sdtContent',W+'customXml',W+'ins',W+'moveTo'):
                yield from children(child,tag)
    cell_layers={}
    default_table=next((k for k,s in by_id.items() if attr(s,'type')=='table'
                        and attr(s,'default') and on(attr(s,'default'))),None)
    for t in body.iter(W+'tbl'):
        if deleted(t):continue
        rows=[]
        direct=t.find(W+'tblPr')
        styles=chain(attr(t.find(W+'tblPr/'+W+'tblStyle')) or default_table,'table')
        properties=[(src,node.find(W+'tblPr')) for src,node in styles]+[('direct:table',direct)]
        def last(key):
            return next((n.find(W+key) for _,n in reversed(properties)
                         if n is not None and n.find(W+key) is not None),None)
        look=last('tblLook')
        hband=max(1,int(attr(last('tblStyleRowBandSize')) or 1))
        vband=max(1,int(attr(last('tblStyleColBandSize')) or 1))
        live=[tr for tr in children(t,'tr') if tr.find(W+'trPr/'+W+'del') is None]
        def gap(tr,key):return int(attr(tr.find(W+'trPr/'+W+key)) or 0)
        cols=max([len(t.findall(W+'tblGrid/'+W+'gridCol'))]+[
            gap(tr,'gridBefore')+gap(tr,'gridAfter')+sum(int(attr(c.find(W+'tcPr/'+W+'gridSpan')) or 1)
            for c in children(tr,'tc')) for tr in live])
        for row,tr in enumerate(live):
            col=gap(tr,'gridBefore')
            head=tr.find(W+'trPr/'+W+'tblHeader')
            cells=[]
            for tc in children(tr,'tc'):
                merge=tc.find(W+'tcPr/'+W+'vMerge')
                width=int(attr(tc.find(W+'tcPr/'+W+'gridSpan')) or 1)
                flags=active_conditions(look,[tr.find(W+'trPr/'+W+'cnfStyle'),tc.find(W+'tcPr/'+W+'cnfStyle')],
                                        row,col,len(live),cols,width,hband,vband)
                layers=styles+[(src+'/'+flag,cond) for flag in flags for src,style in styles
                               for cond in style.findall(W+'tblStylePr') if attr(cond,'type')==flag]
                cell_layers[tc]=layers
                cp=[(src,node.find(W+'tblPr')) for src,node in layers[len(styles):]]
                cp.append(('direct:table',direct))
                cp.extend(('tc:'+src,node.find(W+'tcPr')) for src,node in layers)
                cp.extend([('row:tblPrEx',tr.find(W+'tblPrEx')),('tc:direct:cell',tc.find(W+'tcPr'))])
                effective,trace=cell_properties(properties[:-1]+cp)
                col+=width
                cells.append(dict(span=width,conditions=flags,effective=effective,trace=trace,
                    merge=(attr(merge) or 'continue') if merge is not None else None,
                    direction=attr(tc.find(W+'tcPr/'+W+'textDirection'))))
            gaps={k:int(attr(tr.find(W+'trPr/'+W+k)) or 0) for k in ('gridBefore','gridAfter')}
            rows.append(dict(header=head is not None and on(attr(head)),cells=cells,**gaps))
        spacing=last('tblCellSpacing')
        finish_grid(rows,cols,int(attr(spacing,'w') or 0))
        tables.append(rows)
    for pic in body.iter(W+'drawing'):
        rect=pic.find('.//'+A+'srcRect')
        drawings.append(dict(crop={k:float(rect.get(k,'0'))/100000 for k in 'ltrb'} if rect is not None else None))
    for pi,p in enumerate(body.iter(W+'p'),1):
        pp=p.find(W+'pPr')
        ps=attr(p.find(W+'pPr/'+W+'pStyle'))
        para=chain(ps or default,'paragraph')
        table=next((e for e in ancestors(p) if e.tag==W+'tbl'),None)
        tbl=cell_layers.get(next((e for e in ancestors(p) if e.tag==W+'tc'),None),[])
        for ri,r in enumerate(p.iter(W+'r'),1):
            parents=list(ancestors(r))
            if next(e for e in parents if e.tag==W+'p')!=p: continue
            if deleted(r):continue
            text=''.join(t.text or '' for t in r.findall(W+'t'))
            if not text: continue
            vals,trace={},{}
            def put(k,v):
                if v is not None:
                    vals[k]=v
                    trace.setdefault(k,[]).append([source,v])
            def apply(node,paragraph=False,prior=None):
                if node is None: return
                for el in node:
                    k=el.tag.removeprefix(W)
                    v=attr(el)
                    if paragraph:
                        if k in ('jc','outlineLvl'): put(k,v)
                        if k=='shd': put('fill',attr(el,'fill'))
                        if k=='pBdr':
                            side=el.find(W+'left')
                            if side is not None:
                                put('border',[attr(side),attr(side,'sz'),attr(side,'color')])
                        if k=='bidi': put(k,on(v))
                        if k in ('ind','spacing'):
                            for a,x in el.attrib.items(): put(k+'.'+a.removeprefix(W),x)
                    elif k=='rFonts':
                        for slot in SLOTS:
                            token=attr(el,slot+'Theme') or (attr(el,'cstheme') if slot=='cs' else None)
                            if token:
                                put(slot,font(token) or 'theme:'+token)
                                trace[slot][-1].append(token)
                            else: put(slot,attr(el,slot))
                    elif k in TOGGLES:
                        # A basedOn chain supplies one value per hierarchy level.
                        # Re-evaluate each declaration against the incoming level.
                        put(k,(bool(prior.get(k)) ^ on(v) ^ bool(defaults.get(k))) if prior is not None else on(v))
                        trace[k][-1].append('raw='+('on' if v is None else v))
                    elif k in ('rtl','webHidden'): put(k,on(v))
                    elif k in ('sz','szCs') and v and v.isdigit(): put(k,float(v)/2)
                    elif k=='color' and attr(el,'themeColor'): put(k,'theme:'+attr(el,'themeColor'))
                    elif k in ('color','highlight','u','vertAlign'): put(k,v)
            source='docDefaults'
            if dd is not None:
                apply(dd.find(W+'rPrDefault/'+W+'rPr'))
                apply(dd.find(W+'pPrDefault/'+W+'pPr'),True)
            defaults=vals.copy()
            for layer in (tbl,para):
                prior=vals.copy()
                for source,style in layer:
                    apply(style.find(W+'rPr'),prior=prior)
                    apply(style.find(W+'pPr'),True)
            source='direct:p'
            apply(pp,True)
            prior=vals.copy()
            for source,style in chain(attr(r.find(W+'rPr/'+W+'rStyle')),'character'):
                apply(style.find(W+'rPr'),prior=prior)
            source='direct:r'
            apply(r.find(W+'rPr'))
            runs.append(dict(id=f'p{pi}/r{ri}',text=text,implicit=not ps,table=table is not None,
                             effective=vals,trace=trace))
    weights=Counter()
    for run in runs:
        v=run['effective']
        if not run['table'] and v.get('sz') and not v.get('vanish') and v.get('outlineLvl','9')=='9':
            weights[v['sz']]+=len(run['text'].strip())
    base=min(weights,key=lambda n:(-weights[n],n)) if weights else None
    return dict(runs=runs,tables=tables,drawings=drawings,warnings=warnings,
                basePt=base,weights=weights,notes=references,formStates=forms)

if __name__=='__main__':
    print(json.dumps(read(Path(sys.argv[1])),ensure_ascii=False,indent=2))
