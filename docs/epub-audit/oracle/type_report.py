"""Compare only the marked paragraphs in Type v1, Vertical, C14 and C16."""
import csv,json,sys
from pathlib import Path
root=Path(sys.argv[1])
read=lambda p:json.loads(p.read_text())
def string(chars):
    return ''.join(c[0] for c in chars)
def base(p):
    return ''.join(r['value'] for r in p['runs'])
def pairs(src):
    return [(p['id'],r['value'],r['rt']) for p in src for r in p['runs'] if r['rt'] is not None]
def aligned(r):
    a,b,l,t,x,y,c=r
    return t<min(i[2] for i in c) and l<=c[-1][3] and x>=c[0][1]
def checks(m,src,width):
    rows=m['rows']
    assert len(rows)==len(src)==7
    for n,(p,row) in enumerate(zip(src,rows),1):
        yield n,'逻辑顺序 '+base(p),string(row),string(row)==base(p)
        l=min(c[1] for c in row)
        r=max(c[3] for c in row)
        yield n,'逐字左右边界',f'{l}..{r}',l>=0 and r<=width
        if n>1:
            yield n,'段间不遮挡',str(row[0][2]),min(c[2] for c in row)>=max(c[4] for c in rows[n-2])
    a,j,b,h,s,long,v=rows
    for n,r,lo,hi,lang in [(1,a,0,3,'zh-CN'),(1,a,3,10,'en-US'),(2,j,0,3,'ja-JP'),(3,b,0,5,'ar-SA'),(4,h,3,7,'he-IL'),(7,v,0,4,'zh-TW')]:
        got=sorted(set(c[5] for c in r[lo:hi]))
        yield n,f'语言 [{lo},{hi}) {lang}',str(got),got==[lang]
    breaks=[u[0]+w[0] for u,w in zip(a,a[1:]) if u[1]>w[1]]
    yield 1,'kinsoku 行尾行首',str(breaks),all(x[0]!='《' and x[1] not in '》，。' for x in breaks)
    yield 1,'U+00A0 同行',string(a[3:10]),a[7][0]=='\xa0' and a[3][2]==a[9][2]
    for i,(_,word,rt) in enumerate(pairs(src)):
        r=m['rubies'][i]
        yield 2,word+'→'+rt,str(r[:2]),r[:2]==[word,rt] and aligned(r)
    yield 3,'bidi 段和 rtl 隔离',m['dir'],m['dir']=='rtl' and b[0][6:8]==['rtl','isolate']
    for n,row,digits in [(3,b,'123'),(4,h,'45')]:
        x=[c[1] for c in row if c[0] in digits]
        yield n,'数字递增 '+digits,str(x),len(x)==len(digits) and x==sorted(x)
    yield 4,'括号组在希伯来文左侧且隔离',str([h[8][1],h[6][1]]),h[8][1]<h[6][1] and h[3][6:8]==['rtl','isolate']
    yield 5,'dot',m['mark'],m['mark']=='dot'
    yield 5,'20 twip',m['spacing'],abs(float(m['spacing'][:-2])-4/3)<.01
    yield 5,'上下标 2/i',str(m['scripts']),m['scripts']==['2','i'] and s[3][2]<s[4][2]
    yield 7,'tbRl 纵向推进',v[0][8],v[0][8] in ('vertical-rl','sideways-rl') and v[0][2]<v[-1][2]
def audit(engine):
    results={}
    def record(key,pos,prop,obs,ok,case):
        results.setdefault((key,pos,prop),[]).append((case,obs,ok))
    for key in ['Type','C14','C16','Vertical']:
        folder=root/'vertical' if key=='Vertical' else root
        if not (folder/(key+'.json')).exists() and key=='Vertical':continue
        src=read(folder/(key+'.json'))
        data=read(folder/(key+'-'+engine)/'range.json')
        for case,m in data.items():
            if not case[0].isdigit():continue
            if key=='Type':
                for n,prop,obs,ok in checks(m,src,int(case.split('-')[0])):
                    record(key,src[n-1]['id'],prop,obs,ok,case)
            elif key=='Vertical':
                v,o=m
                record(key,src[0]['id'],'tbRlV '+base(src[0]),o,string(v)==base(src[0]) and o=='upright' and v[0][8]=='vertical-rl' and v[0][2]<v[-1][2] and all(0<=c[1]<c[3]<=int(case.split('-')[0]) for c in v),case)
            elif key=='C14':
                assert len(m)==len(pairs(src))==11
                for (pos,w,rt),r in zip(pairs(src),m):
                    record(key,pos,w+'→'+rt,str(r[:2]),r[:2]==[w,rt] and aligned(r),case)
            else:
                assert len(m)==3
                for i,(direction,row) in zip([3,4,6],m):
                    p=src[i]
                    record(key,p['id'],'bidi '+base(p),direction+' '+string(row),'bidi' in p['p'] and direction=='rtl' and base(p)==string(row),case)
    return results
a,b=map(audit,['js','go'])
assert a.keys()==b.keys()
errors=0
with (root/'typography.csv').open('w') as f:
    out=csv.writer(f)
    out.writerow(['样本','定位','原稿依据及检查','JS实测(首组及通过数)','Go实测(首组及通过数)','判定','原因','证据'])
    for k in a:
        key,pos,prop=k
        bad=[]
        values=[]
        for engine,items in [('js',a[k]),('go',b[k])]:
            failed=[case for case,obs,ok in items if not ok]
            values.append(f'{items[0][1]} ({len(items)-len(failed)}/{len(items)})')
            if failed:bad.append(engine+' '+','.join(failed))
        errors+=bool(bad)
        out.writerow([key,pos,prop,*values,'失败' if bad else '通过',' '.join(bad) or '符合该项检查',' | '.join(('vertical/' if key=='Vertical' else '')+key+'-'+e+'/range.json' for e in ['js','go'])])
print(len(a),'checks;',errors,'failed')
if errors and '--baseline' not in sys.argv:sys.exit(1)

# Reuse the positive predicates on one independent DOM copy per mutation.
targets={'direction':'bidi 段和 rtl 隔离','ruby':'東京→とうきょう','space':'U+00A0 同行'}
src=read(root/'Type.json')
with (root/'negative.csv').open('w') as f:
    out=csv.writer(f)
    out.writerow(['engine','copy','expected','detected','miss','false_positive'])
    for e in ['js','go']:
        data=read(root/f'Type-{e}/range.json')
        for case in [*targets,'768-100']:
            expected={case} if case in targets else set()
            measured={prop:ok for _,prop,_,ok in checks(data[case],src,768)}
            detected={k for k,v in targets.items() if not measured[v]}
            out.writerow([e,case,','.join(expected),','.join(sorted(detected)),len(expected-detected),len(detected-expected)])
            assert expected==detected
