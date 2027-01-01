"""Measure monochrome ink and flag hollow rectangles on the controlled fixture."""
from pathlib import Path
from PIL import Image,ImageOps,ImageChops
import csv,json,sys,collections,difflib

root=Path(sys.argv[1])
expected=json.loads((root/'expected.json').read_text())
counts=collections.Counter()
changes=[]
def pixels(image,row):
    l,t,r,b=row['box']
    ink=ImageOps.invert(image.convert('L')).crop((0,round(t)-5,image.width,round(b)+5)).point(lambda x:255 if x>80 else 0)
    x,y,u,v=ink.getbbox()
    assert x>0 and u<image.width and y>0 and v<ink.height,(row,x,y,u,v)
    w,h=u-x,v-y
    if w<7 or not 0.65*h<=w<=1.1*h:
        return False
    # Four dark sides with an empty centre. Only a candidate, inspect the screenshots.
    return (not ink.crop((x+w//4,y+h//4,u-w//4,v-h//4)).getbbox()
            and all(ink.crop((a,c,a+2,c+2)).getbbox() for a,c in [(x,y),(x,v-2),(u-2,y),(u-2,v-2)]))

def observation(r):
    return ' '.join('U+%04X'%ord(c) for c in r['text'])+' / '+r['css']+' / '+','.join(f[0] for f in r['fonts'])

with (root/'glyphs.csv').open('w',encoding='utf-8-sig') as out:
    writer=csv.writer(out,lineterminator='\n')
    writer.writerow(['样本','嵌入','word/document.xml','原稿槽位或符号','期望','JS 码点/CSS/CDP','Go 码点/CSS/CDP','判定','原因','证据'])
    for mode in ['true','false']:
        actual=[]
        boxes=collections.Counter()
        for engine in ['js','go']:
            stem=mode+'/Fonts-'+engine
            result=json.loads((root/(stem+'.view.json')).read_text())
            assert len(result['cases'])==12
            for key,case in result['cases'].items():
                assert not case['errors'],(stem,key,case['errors'])
                img=Image.open(root/(stem+'-'+key+'.png'))
                for i,row in enumerate(case['rows'],1):
                    assert row['fonts'] and float(row['size'][:-2])==16*int(key.split('-')[1])/100
                    if pixels(img,row):
                        boxes[i]+=1
                if len(sys.argv)>2:
                    old=Image.open(Path(sys.argv[2])/(stem+'-'+key+'.png'))
                    changes.append([stem,key,ImageChops.difference(img,old).getbbox()])
            for fault,issues in result['faults'].items():
                assert issues==[fault]
            actual.append(result['cases']['320-100']['rows'])
        print(mode,boxes)
        for i,(src,a,b) in enumerate(zip(expected,*actual),1):
            status,reason='通过','码点、槽位与实绘检查'
            if i in (7,8):
                status,reason='允许差异','字体回退'
            if boxes[i]:
                status='允许差异' if i==11 and mode=='false' else '失败'
                reason=f'{boxes[i]}/24 空框候选'
            counts[status]+=1
            writer.writerow(['Fonts.docx',mode,f'p{i}/r1',src['source'],src['text'],observation(a),observation(b),status,reason,'; '.join(f'{mode}/Fonts-{engine}.view.json' for engine in ['js','go'])])
if len(sys.argv)>2:
    (root/'pixel-diff.json').write_text(json.dumps(changes,indent=1))
    lines=[]
    for file in sorted(root.glob('*/*/EPUB/**/*')):
        if file.name not in ['ch001.xhtml','styles.css','stylesheet2.css']:
            continue
        rel=file.relative_to(root)
        lines.extend(difflib.unified_diff((Path(sys.argv[2])/rel).read_text().splitlines(True),file.read_text().splitlines(True),'before/'+str(rel),'after/'+str(rel),n=0))
    (root/'code.diff').write_text(''.join(lines))
print(counts)
