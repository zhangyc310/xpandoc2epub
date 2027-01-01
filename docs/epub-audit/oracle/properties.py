import re
from locate import norm as canon

def observed(prop,rows,expected):
    if prop=='visibility':return any(x['visible'] for x in rows)
    if not rows:return 'absent'
    values=set()
    for r in rows:
        if prop in ('ascii','eastAsia'):
            v=r['font'].split(',')[0].strip(' "\'')
        else:v=r[prop]
        if prop=='color' and v.startswith('rgb('):
            v=''.join(f'{int(c):02X}' for c in re.findall(r'\d+',v))
        if prop=='sz' and abs(v-expected)<.05:v=expected
        values.add(str(v))
    return '|'.join(sorted(values))

def props(run,doc):
    v=run['effective']
    hidden=v.get('vanish') or v.get('webHidden')
    yield 'visibility',not hidden
    if hidden:return
    for k in ('b','i','sz','color','jc'):
        if k not in v:continue
        val=v[k]
        if k=='color' and not re.fullmatch('[0-9a-fA-F]{6}',val):continue
        if k=='color':val=val.upper()
        if k=='jc' and val=='both':val='justify'
        if k=='sz':
            if not doc['basePt']:continue
            val=round(val*12/doc['basePt'],4)
        yield k,val
    for k,pattern in [('ascii','[A-Za-z]+'),('eastAsia','[一-鿿]+')]:
        if v.get(k) and not v[k].startswith('theme:') and re.fullmatch(pattern,canon(run['text'])):
            yield k,v[k]
    if v.get('outlineLvl','9') in list('012345'):yield 'heading',int(v['outlineLvl'])
