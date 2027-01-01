"""Word table layout flags, with conditional origins separate from the converters."""
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
ORDER=('wholeTable','band1Vert','band2Vert','band1Horz','band2Horz','firstCol','lastCol',
       'firstRow','lastRow','nwCell','neCell','swCell','seCell')
BITS=('firstRow','lastRow','firstColumn','lastColumn','oddVBand','evenVBand','oddHBand',
      'evenHBand','firstRowLastColumn','firstRowFirstColumn','lastRowLastColumn','lastRowFirstColumn')
FLAGS=('firstRow','lastRow','firstCol','lastCol','band1Vert','band2Vert','band1Horz',
       'band2Horz','neCell','nwCell','seCell','swCell')

def active_conditions(look, cnfs, row, col, rows, cols, width, hband, vband):
    attrs={} if look is None else look.attrib
    mask=int(attrs.get(W+'val','0'),16)
    def flag(key,bit):
        if W+key in attrs:return attrs[W+key] in ('1','true','on')
        return bool(mask & bit)
    top,bottom,left,right,no_h,no_v=[flag(k,32<<i) for i,k in enumerate(
        ('firstRow','lastRow','firstColumn','lastColumn','noHBand','noVBand'))]
    flags={'wholeTable'}
    edges=(top and row==0,bottom and row==rows-1,left and col==0,right and col+width==cols)
    flags.update(k for k,enabled in zip(FLAGS,edges) if enabled)
    if not no_h and not any(edges[:2]):
        flags.add('band1Horz' if ((row-int(top))//hband)%2==0 else 'band2Horz')
    if not no_v and not any(edges[2:]):
        flags.add('band1Vert' if ((col-int(left))//vband)%2==0 else 'band2Vert')
    # Combine row and cell flags. Named attributes override the packed bit in that node.
    explicit=set()
    for cnf in cnfs:
        if cnf is None:continue
        bits=cnf.get(W+'val','').ljust(12,'0')
        for i,(key,name) in enumerate(zip(BITS,FLAGS)):
            if cnf.get(W+key,bits[i]) in ('1','on','true'):explicit.add(name)
    for a,b in [('band1Vert','band2Vert'),('band1Horz','band2Horz')]:
        if explicit & {a,b}:flags.difference_update((a,b))
    flags.update(explicit)
    for enabled,name in zip((top,bottom,left,right),FLAGS):
        if not enabled:flags.discard(name)
    if no_h:flags.difference_update(FLAGS[6:8])
    if no_v:flags.difference_update(FLAGS[4:6])
    for name,a,b,enabled in [('nwCell','firstRow','firstCol',top and left),
                             ('neCell','firstRow','lastCol',top and right),
                             ('swCell','lastRow','firstCol',bottom and left),
                             ('seCell','lastRow','lastCol',bottom and right)]:
        if not enabled:flags.discard(name)
        elif a in flags and b in flags:flags.add(name)
    return [k for k in ORDER if k in flags]

def cell_properties(layers):
    trace={}
    for source,pr in layers:
        if pr is None:continue
        for child in pr:
            name=child.tag.removeprefix(W)
            if name in ('tcBorders','tcMar','tblCellMar','tblBorders'):
                for edge in child:
                    key=('border.' if name.endswith('Borders') else 'margin.')+edge.tag.removeprefix(W)
                    trace.setdefault(key,[]).append([source,{a.removeprefix(W):v for a,v in edge.attrib.items()}])
            elif name in ('shd','textDirection','vAlign','noWrap'):
                trace.setdefault(name,[]).append([source,{a.removeprefix(W):v for a,v in child.attrib.items()}])
    return {k:v[-1][1] for k,v in trace.items()},trace

# MS-OI29500 2.1.169. Keep the two candidates for independent review.
STROKES='single thick double dotted dashed - - dotDash dotDotDash triple thinThickSmallGap thickThinSmallGap thinThickThinSmallGap thinThickMediumGap thickThinMediumGap thinThickThinMediumGap thinThickLargeGap thickThinLargeGap thinThickThinLargeGap wave doubleWave dashSmallGap dashDotStroked threeDEmboss threeDEngrave outset inset'.split()

def conflict(a,b):
    def score(edge):
        v=edge.get('val','single')
        n=STROKES.index(v)+1 if v in STROKES else 1
        return (1 if v in ('dotted','dashed') else n*int(edge.get('sz') or 4),-n)
    for edge in (a,b):
        if edge and edge.get('val')=='nil':return edge,'nil'
    live=[x for x in (a,b) if x and x.get('val')!='none']
    if len(live)<2:return (live or [None])[0],'unopposed'
    if score(a)==score(b) and a!=b:return a,'tie-review'
    return max(live,key=score),'weight'

def finish_grid(rows,cols,spacing=0):
    grid={}
    for y,row in enumerate(rows):
        x=row['gridBefore']
        for cell in row['cells']:
            w=cell['span']
            cell.update(column=x,row=y,rowspan=1,edges={})
            origin=grid.get((y-1,x))
            if cell['merge']=='continue':
                if origin and origin['merge']=='restart' and origin['column']==x and origin['span']==w:
                    origin['rowspan']+=1
                    cell.update(rowspan=0,owner=[origin['row'],x])
                else:cell['warning']='unmatched continuation'
            for i in range(x,x+w):grid[y,i]=cell if cell['rowspan'] else origin
            x+=w
    def pick(cell,side,outer):
        key='border.'+side
        inner='border.'+('insideH' if side in ('top','bottom') else 'insideV')
        for layer in ('cell','table'):
            for prop in ([key,inner] if layer=='cell' and not outer else [key if outer else inner]):
                for src,value in reversed(cell['trace'].get(prop,[])):
                    if (src.startswith('tc:'))==(layer=='cell') and value.get('val')!='none':
                        return dict(value,source=src,property=prop)
        return None
    physical={}
    for row in rows:
        for c in row['cells']:
            for x in range(c['column'],c['column']+c['span']):physical[c['row'],x]=c
    for (y,x),cell in grid.items():
        for side,dy,dx,opp in [('top',-1,0,'bottom'),('bottom',1,0,'top'),('left',0,-1,'right'),('right',0,1,'left')]:
            other=grid.get((y+dy,x+dx))
            if other is cell:continue
            a=pick(physical[y,x],side,other is None)
            b=pick(physical[y+dy,x+dx],opp,False) if other else None
            winner,reason=(a,'separate') if spacing else conflict(b,a) if dy+dx<0 else conflict(a,b)
            cell['edges'].setdefault(side,[]).append(dict(at=[y,x],local=a,neighbor=b,winner=winner,reason=reason))
