"""Reconcile the frozen 89 differences without suppressing observed values."""
import csv,json,re,sys
from pathlib import Path
from collections import Counter
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from urllib.parse import urljoin

work=Path(sys.argv[1]).resolve()
def records(path):
    with path.open() as f:
        for row in list(csv.reader(f))[1:]:
            yield tuple(row[:3]),row[3:]
old=[(key,v) for key,v in records(Path(__file__).resolve().parents[1]/'alignment/comparison.csv') if '!' in v[-2:]]
new=dict(records(work/'comparison.csv'))
assert len(old)==len(set(k for k,v in old))==89
extra=json.loads((work/'secondary.json').read_text())
spine=json.loads((work/'spine.json').read_text())

def gradient(doc,values):
    with ZipFile(Path('probe')/(doc+'.docx')) as z:
        paras=ET.fromstring(z.read('word/document.xml')).findall('.//{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p')
    grad=paras[91].find('.//{*}textFill/{*}gradFill')
    def attr(e,k):return next(v for a,v in e.attrib.items() if a.split("}")[-1]==k)
    stops=[(int(attr(s,'pos'))/1000,attr(s.find('{*}srgbClr'),'val')) for s in grad.findall('.//{*}gs')]
    assert attr(grad.find('{*}lin'),'ang')=='5400000' and len(stops)==2
    for engine,value in zip(('js','go'),values):
        ref=re.fullmatch(r'url\("#([^"]+)"\)',value)[1]
        targets=[g for f in spine[doc+'-'+engine] for g in ET.parse(f).iterfind('.//{*}linearGradient') if g.get('id')==ref]
        g,=targets
        assert [g.get(k) for k in ('x1','y1','x2','y2')]==['50%','0%','50%','100%']
        assert [(float(s.get('offset').rstrip('%')),s.get('stop-color').lstrip('#')) for s in g.findall('{*}stop')]==stops
    return '渐变方向与色标 '+str(stops)

def check_index(doc):
    for engine in ('js','go'):
        roots={f:ET.parse(f) for f in spine[doc+'-'+engine]}
        hits=[]
        for f,root in roots.items():
            for a in root.findall('.//{*}a'):
                target=urljoin(f,a.get('href',''))
                if target.endswith(('#docx-xe-3','#docx-xe-7')):
                    file,anchor=target.split('#')
                    assert len(roots[file].findall(f'.//*[@id="{anchor}"]'))==1
                    hits.append((''.join(a.itertext()),anchor))
        assert hits==[('[1]','docx-xe-3'),('[2]','docx-xe-7')],hits
    return '表格索引 2, 6 → [1] [2]，目标 docx-xe-3、7 各唯一'

def classify(key,v):
    doc,run,prop=key
    if v[-2:]==['=','=']:
        if prop=='b':return '开关计算','同一 basedOn 链取最后声明'
        if prop=='eastAsia':return ('绘图字体' if doc.startswith('C08-') else 'Go 中文字体'),v[3]
        assert prop=='sz' and doc.startswith('C08-')
        return '固定字号','SVG 或链接文本框使用原始 pt'
    pair=extra['/'.join(key)]
    rows=sum(pair,[])
    if prop=='visibility':
        assert doc.startswith('C10-') and run=='p130/r6'
        return '索引替代',check_index(doc)
    assert all(pair)
    if prop=='color':
        assert doc.startswith('C08-') and run=='p92/r1'
        return '渐变',gradient(doc,v[1:3])
    if prop=='jc':
        assert all(r['lang']=='th-TH' and r['jc']=='start' for r in rows)
        return '泰文对齐','th-TH，默认两端对齐转为起始对齐'
    assert prop=='sz'
    if all(r['cap'] for r in rows):
        assert abs(float(v[1])-43.2)<.01 and v[0]==v[2]
        return '首字下沉','JS 三行 × 1.2em，Go 按来源字号'
    if run in ('p47/r3','p47/r7'):
        tag='sub' if run.endswith('3') else 'sup'
        assert all(r['tag']==tag for r in rows)
        return '上下标',tag
    stack=all(r['stack'] for r in rows)
    scale=.5 if stack else 1
    assert all(abs(r['zoomPt']-float(v[0])*scale)<.05 for r in rows),key
    return ('双行合一' if stack else '小字号'),'根字号四倍折算 pt '+str(sorted(set(round(r['zoomPt'],4) for r in rows)))

result=[]
for key,before in old:
    after=new[key]
    reason,evidence=classify(key,after)
    result.append([*key,*before[:3],*after[:3],*after[-2:],reason,evidence])
assert {k for k,v in new.items() if '!' in v[-2:]}<={k for k,v in old}
assert sum(k[-1]=='shd' and v[-2:]==['=','='] for k,v in new.items())==23
with (work/'ledger.csv').open('w') as f:
    csv.writer(f,lineterminator='\n').writerows([['doc','source','property','oldWord','oldJS','oldGo','word','js','go','jsMatch','goMatch','category','evidence'],*result])
print(Counter(row[-2] for row in result))
