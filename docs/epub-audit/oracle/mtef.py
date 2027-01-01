"""Read Equation Native from the pinned MathType corpus. No converter imports."""
import io
import olefile
from math_tree import glyphs,op,join,scripts

class Reader:
    def __init__(self,data):
        with olefile.OleFileIO(io.BytesIO(data)) as doc:
            raw=doc.openstream('Equation Native').read()
        self.stream=io.BytesIO(raw)
        start=self.uint(2)
        self.take(6)
        length=self.uint(4)
        if start!=28 or length>len(raw)-start or any(raw[start+length:]):raise ValueError('Equation Native length')
        self.stream=io.BytesIO(raw[start:start+length])
        self.version=self.uint()
        self.take(4)
        self.inline=None
        if self.version==5:
            self.string()
            self.inline=bool(self.uint()&1)
        elif self.version!=3:raise ValueError('version')
        self.records=self.group()
        if self.stream.read():raise ValueError('trailing bytes')

    def take(self,n):
        b=self.stream.read(n)
        if len(b)!=n:raise ValueError('truncated record')
        return b

    def uint(self,n=1):return int.from_bytes(self.take(n),'little')
    def number(self):
        b=self.uint()
        return self.uint(2) if b==255 else b

    def string(self):
        while self.uint():pass

    def group(self,depth=0):
        if depth>64:raise ValueError('depth')
        out=[]
        v3=self.version==3
        u=self.uint
        def children():return self.group(depth+1)
        while True:
            code=u()
            if not code:return out
            k=code&15 if v3 else code
            flags=code>>4 if v3 else u() if 1<=k<=6 or k==16 else 0
            if flags&8 and self.take(2)==b'\x80\x80':self.take(4)
            if k==1 and flags&4:self.take(2)
            if k==4:self.take(2)
            if k==7 or k in (1,4) and flags&2:self.take(3*u())
            if k==1:out.append(('line',[] if flags&1 else children()))
            elif k==2:
                face=u()
                if face==255 and not v3:self.take(2)
                if flags&32:raise ValueError('font-only')
                char=chr(u(2))
                if not v3:self.take(2 if flags&16 else 1 if flags&4 else 0)
                out.append(('char',char,children() if flags&(2 if v3 else 1) else []))
            elif k==3:
                s,v=u(),u()
                if not v3 and v&128:v=(v&127)+256*u()
                if u():raise ValueError('options')
                out.append(('template',s,v,children()))
            elif k==4:out.append(('pile',children()))
            elif k==5:
                self.take(3)
                r,c=u(),u()
                self.take(r//4+c//4+2)
                cells=children()
                if not c or not r or len(cells)!=r*c:raise ValueError('matrix')
                out.append(('matrix',c,cells))
            elif k==6:
                out.append(u())
                if v3 and u():raise ValueError('embellishment')
            elif k==8:
                self.number()
                u()
                if v3:self.string()
            elif k==9:self.take({100:3,101:2}.get(u(),1))
            elif k==7 or 10<=k<=14:pass
            elif k==15:self.number()
            elif k==16:
                self.take(8 if flags&1 else 6)
                if flags&4:self.string()
            elif k==17:
                self.number()
                self.string()
            elif k==18:
                u()
                for _ in range(2):
                    count=u()
                    while count>0:
                        b=u()
                        count-=(b>>4==15)+(b&15==15)
                for _ in range(u()):
                    if self.number():u()
            elif k==19:self.string()
            elif k>=100:self.take(self.number())
            else:raise ValueError(k)

    def tree(self):
        return self.sequence(self.records)

    def sequence(self,records):
        # Keep template results grouped until all scripts have bound to their base.
        groups=[]
        pending=[]
        for item in records:
            kind=item[0]
            if kind=='template':
                _,s,v,content=item
                if (self.version==3 and s==15) or (self.version==5 and s in (27,28,29)):
                    lo,hi=[self.sequence([a]) for a in content]
                    if self.version==5:
                        if v not in (0,1) or (s==27 and hi) or (s==28 and lo):raise ValueError('script slots')
                    if self.version==5 and v==1:
                        pending.extend([lo,hi])
                        continue
                    base=groups.pop() if groups else ()
                    value=scripts(base,lo,hi)
                else:value=self.template(s,v,content)
            elif kind=='char':
                _,c,marks=item
                if ord(c) in (0xeb01,0xeb02,0xeb04,0xeb05,0xef02,0xef04,0xef05):continue
                value=glyphs(c)
                for mark in marks:value=accent(mark,value)
            elif kind=='line':value=self.sequence(item[1])
            elif kind in ('matrix','pile'):
                cols=item[1] if kind=='matrix' else 1
                cells=[self.sequence([n]) for n in item[-1]]
                value=op('table',*(op('row',*cells[i:i+cols]) for i in range(0,len(cells),cols)))
            else:raise ValueError(kind)
            if pending:
                value=op('multi',value,op('pre'),*pending)
                pending=[]
            groups.append(value)
        if pending:raise ValueError('missing base')
        return join(groups)

    def template(self,s,v,content):
        slots=[self.sequence([n]) for n in content if n[0]!='char']
        signs=''.join(n[1] for n in content if n[0]=='char')
        if self.version==3 and s>7:s={13:10,14:11,39:23,29:16}[s]
        if s<=9 or s==30:
            marks=signs.translate(str.maketrans('〈〉〚〛','⌈⌉⌊⌋||‖‖⟨⟩⟦⟧'))
            if s==30:return glyphs(marks.replace('|','').strip('⟩'))+slots[0]+('|',)+slots[1]+glyphs('⟩' if '⟩' in marks else '')
            left=self.version==3 and v!=2 or self.version==5 and (s==9 or v&1)
            cut=int(bool(left))
            return glyphs(marks[:cut])+slots[0]+glyphs(marks[cut:])
        if s==10:return op('root',*slots)
        if s==11 and v in (0,1):return op('fraction',*slots)
        if s==14:
            hi,lo=slots
            if bool(v&4)!=bool(hi) or bool(v&8)!=bool(lo):raise ValueError('arrow slots')
            arrow=glyphs(signs[-1])
            if len(signs)==2:arrow=scripts(arrow,(),glyphs(signs[0]),True)
            return scripts(arrow,lo,hi,True)
        if 15<=s<=22:
            body,lo,hi=slots[:3]
            if self.version==5 and (bool(v&16)!=bool(lo) or bool(v&32)!=bool(hi)):
                raise ValueError('limit flags')
            if s==15:base=glyphs({1:'∫',2:'∬',3:'∭',5:'∮',6:'∯',7:'∰',9:'∲',13:'∳'}[v&15])
            elif s==22:base=slots[3]
            else:base=glyphs('∑∏∐⋃⋂'[s-16])
            return scripts(base,lo,hi,self.version==3 or bool(v&64))+body
        if s==23:return scripts(*slots,under=True)
        if s in (24,25):
            base,label=slots
            for mark in [glyphs(('⏞⏟' if s==24 else '⎴⎵')[1-v]),label]:
                base=scripts(base,() if v else mark,mark if v else (),True)
            return base
        raise ValueError((s,v))

def accent(n,base):
    if n in (5,6,18):return scripts(base,(),glyphs({5:'′',6:'″',18:'‴'}[n]))
    if n==7:return op('multi',base,op('pre'),(),('‵',))
    if n in (10,16,21,22,23):
        return op('enclose:'+{10:'updiagonalstrike',16:'horizontalstrike',21:'updiagonalstrike downdiagonalstrike',
            22:'updiagonalstrike',23:'downdiagonalstrike'}[n],base)
    over=dict(zip([2,3,4,24,8,9,17,19,20,11,12,13,14,15],'˙¨⃛⃜~^¯⌢⌣→←↔⇀↼'))
    below=dict(enumerate('˙¨⃛⃜¯~⌢⌣→←↔⇀↼',25))
    return scripts(base,(),glyphs(over[n]),True) if n in over else scripts(base,glyphs(below[n]),(),True)
