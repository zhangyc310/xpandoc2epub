"""Audit only the two known Echo layouts and the existing C03 control."""
import csv
import json
import shutil
import re
import sys
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from properties import observed, props
from word import read, attr, W, A

root, dest = map(Path,sys.argv[1:3])
dest.mkdir(parents=True,exist_ok=True)
rows=[]
faults=[]
engines=('js','go')
summary=json.loads((root/'summary.json').read_text())
assert all(not r['exit'] and not r['counts'] for r in summary['results'])
shutil.copy(root/'summary.json',dest)
samples={r['sample'] for r in summary['results']}
for sample in sorted(samples):
    for e in engines:
        key=sample+'-'+e
        src=root/'audit'/key
        # Keep actual linked stylesheets and spine markup, including unchanged rules.
        for file in src.rglob('*'):
            if file.suffix in {'.css','.xhtml'}:
                target=dest/key/file.relative_to(src)
                target.parent.mkdir(parents=True,exist_ok=True)
                shutil.copy(file,target)

def basis(path):
    doc=read(path)
    with ZipFile(path) as z:
        links={r.get('Type').split('/')[-1]:r.get('Target') for r in ET.fromstring(z.read('word/_rels/document.xml.rels'))}
        assert links==dict(styles='styles.xml',theme='theme/theme1.xml',numbering='numbering.xml')
        theme=ET.fromstring(z.read('word/'+links['theme']))
        nums=ET.fromstring(z.read('word/'+links['numbering']))
        body=ET.fromstring(z.read('word/document.xml'))
    assert len(doc['runs'])==12 and all(r['text']=='Echo' for r in doc['runs'])
    assert doc['warnings']==[['paragraph','Absent','missing/type'],['paragraph','X','cycle']]
    num=list(body.iter(W+'p'))[11].find(W+'pPr/'+W+'numPr')
    nid,level=[attr(num.find(W+k)) for k in ('numId','ilvl')]
    inst=next(n for n in nums.findall(W+'num') if attr(n,'numId')==nid)
    aid=attr(inst.find(W+'abstractNumId'))
    abstract=next(n for n in nums.findall(W+'abstractNum') if attr(n,'abstractNumId')==aid)
    lvl=next(n for n in abstract.findall(W+'lvl') if attr(n,'ilvl')==level)
    origin=f'word/numbering.xml num={nid} abstract={aid} lvl={level}'
    assert attr(lvl.find(W+'lvlText'))=='%1.' and attr(lvl.find(W+'start'))=='1'
    for i,run in enumerate(doc['runs']):
        trace=run['trace']
        v=run['effective']
        expected=dict(props(run,doc))
        expected.pop('visibility')
        if v['color'].startswith('theme:'):
            token=v['color'][6:]
            expected['color']=theme.find('.//'+A+token+'/'+A+'srgbClr').get('val')
            trace['color'].append(['word/theme/theme1.xml#'+token,expected['color']])
        if 'u' in v: expected['u']=v['u']!='none'
        if 'fill' in v: expected['fill']=v['fill']
        if 'border' in v:
            kind,size,color=v['border']
            assert kind=='single'
            expected['border']=['solid',int(size)/6,color]
        if 'ind.left' in v:
            expected['left']=int(v['ind.left'])
            trace['left']=trace['ind.left']
        if 'spacing.line' in v:
            assert v['spacing.lineRule']=='auto'
            expected['line']=int(v['spacing.line'])/240
            trace['line']=trace['spacing.line']
        if i==11:
            for k in ('left','hanging'):
                expected[k]=int(attr(lvl.find(W+'pPr/'+W+'ind'),k))
                trace[k]=[[origin+'/pPr/ind',expected[k]]]
        for k,x in expected.items():
            yield i,run['id'],k,x,trace[k]
    rgb=attr(lvl.find(W+'rPr/'+W+'color'))
    yield 12,'p12/marker','color',rgb,[[origin+'/rPr/color',rgb]]

def check(row,k,x):
    if k in ('ascii','color','sz','b','i'):
        y=observed(k,[row],x)
        return y,y==str(x)
    y=row[k]
    if k=='line':return round(y,4),abs(y-x)<.01 or abs(y-x*1.15)<.011
    if k=='border':return y,y[::2]==x[::2] and abs(y[1]-x[1])<1
    return y,x==y

for sample,folder in [('Echo','view'),('DefaultOn','default')]:
    if sample not in samples:continue
    src=root.parent/(sample+'.docx')
    origin=list(basis(src))
    data={}
    for e in engines:
        f=root/folder/(e+'.json')
        data[e]=json.loads(f.read_text())
        for asset in (root/folder).glob(e+'*'):
            shutil.copy(asset,dest/(sample+'-'+asset.name))
        layouts=data[e]['layouts']
        assert len(layouts)==12
        for layout in layouts:
            assert not layout['overlaps'] and all(r['visible'] and not r['clipped'] and not r['covered'] for r in layout['rows']), (sample,e,layout['width'],layout['scale'])
        def errors(records):
            return {(i,k) for i,_,k,x,_ in origin if not check(records[i],k,x)[1]}
        clean=errors(layouts[0]['rows'])
        for fault in data[e]['faults']:
            target=(fault['i'],fault['k'])
            delta=errors(fault['rows'])-clean
            faults.append([sample,e,*target,int(target in delta),int(target not in delta),len(delta-{target})])
    for i,pos,k,x,trace in origin:
        results=[check(data[e]['layouts'][0]['rows'][i],k,x) for e in engines]
        status,reason='通过','单位归一后匹配'
        if not all(r[1] for r in results):status,reason='失败','与有效声明不符'
        if i in (7,8):
            status,reason='未知','缺失父样式' if i==7 else '循环引用，记录截断结果'
        elif status=='通过' and k in ('line','border'):
            status,reason='允许差异','自动行距按浏览器单倍行高调整' if k=='line' else '1pt 边线取整到设备像素'
        rows.append([sample,'word/document.xml#'+pos,k,x,*[r[0] for r in results],status,reason,json.dumps(trace,ensure_ascii=False),sample+'-{js,go}.json layouts[0].rows['+str(i)+']'])
legacy={(x['doc'],x['source'],x['property']) for x in csv.DictReader((Path(__file__).parent.parent/'inheritance/ledger.csv').open())}
for x in csv.DictReader((root/'audit/comparison.csv').open()):
    if not x['doc'].startswith('C03'):continue
    key=tuple(x[k] for k in ('doc','source','property'))
    status='通过' if x['jsMatch']==x['goMatch']=='=' else '未知' if '?' in (x['jsMatch'],x['goMatch']) else '失败'
    rows.append([*key,x['word'],x['js'],x['go'],status,'继承台账复测' if key in legacy else 'C03 对照',x['wordTrace'],'C03-样式-{js,go}.json'])
if 'C03-样式' in samples:
    book=dest/'C03-样式-go/EPUB'
    chapter=ET.parse(book/'text/ch003.xhtml')
    spans=[s for s in chapter.iterfind('.//{*}span') if ''.join(s.itertext())=='基于强调字符再加下划线' and 'docx-normalized-run' in s.get('class','')]
    assert len(spans)==1 and spans[0].find('.//{*}u') is not None
    for cls in spans[0].get('class').split():
        for sheet in (book/'styles').glob('*.css'):
            rules=re.findall(r'\.'+re.escape(cls)+r'\s*\{([^}]*)\}',sheet.read_text())
            assert all('underline' not in rule for rule in rules), (cls,rules)
    for f in (root/'audit').glob('C03*'):
        if f.name.endswith(('-js.json','-go.json','-table.png','.word.json')):shutil.copy(f,dest)
for name,headers,records in [('cascade','sample location property word js go status reason trace evidence',rows),('faults','sample engine index property detected missed falsePositive',faults)]:
    with (dest/(name+'.csv')).open('w',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(headers.split())
        w.writerows(records)
print(Counter((r[0],r[6]) for r in rows))
if '--baseline' not in sys.argv:
    assert not any(r[6]=='失败' for r in rows)
    assert Counter(r[6] for r in rows)=={'通过':1115,'允许差异':28,'未知':19}
    assert len(faults)==12 and all(r[-3:]==[1,0,0] for r in faults)
    assert sum(r[0].startswith('C03') for r in rows)==975
