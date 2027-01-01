"""Independent OMML and Presentation MathML readers for the controlled corpus.
Each value is a sequence of glyphs and typed operations with ordered slots.
"""
from math_sample import M
from unicodedata import normalize
OM='{'+M+'}'
ML='{http://www.w3.org/1998/Math/MathML}'
def tag(e):return e.tag.split('}')[-1]
def glyphs(s):
    return tuple(''.join(normalize('NFC',s or '').replace('-','−').split()))
def join(groups):return tuple(x for group in groups for x in group)
def op(name,*args):return ((name,*args),)
def prop(e,k,default=None):
    v=e.find(OM+tag(e)+'Pr/'+OM+k)
    return default if v is None else v.get(OM+'val','1')
def scripts(base,lo,hi,under=False):
    if not lo and not hi:return base
    return op('limits' if under else 'scripts',base,lo,hi)

def word(e):
    if e is None:return ()
    k=tag(e)
    if k.endswith('Pr'):return ()
    if k=='t':return glyphs(e.text)
    def child(name):return word(e.find(OM+name))
    def many(name):return [word(n) for n in e.findall(OM+name)]
    if k in ('oMath','r','e','num','den','deg','sub','sup','lim','fName','box','func'):
        return join(word(n) for n in e)
    if k=='f':
        style=prop(e,'type')
        return op('nobar' if style=='noBar' else style if style in ('skw','lin') else 'fraction',child('num'),child('den'))
    if k=='rad':
        return op('root',child('e'),() if prop(e,'degHide') in ('1','true','on') else child('deg'))
    if k in ('sSub','sSup','sSubSup'):return scripts(child('e'),child('sub'),child('sup'))
    if k=='sPre':return op('multi',child('e'),op('pre'),child('sub'),child('sup'))
    if k=='nary':
        symbol=prop(e,'chr','∫')
        lo,hi=[() if prop(e,slot+'Hide') in ('1','true','on') else child(slot) for slot in ('sub','sup')]
        return scripts(glyphs(symbol),lo,hi,prop(e,'limLoc')=='undOvr')+child('e')
    if k in ('limLow','limUpp','bar','acc'):
        below=k=='limLow' or k=='bar' and prop(e,'pos')=='bot'
        limit=child('lim') if k.startswith('lim') else glyphs(prop(e,'chr','_' if below else '¯'))
        return scripts(child('e'),limit if below else (),() if below else limit,True)
    if k=='d':
        out=glyphs(prop(e,'begChr','('))
        for i,item in enumerate(many('e')):
            if i:out+=glyphs(prop(e,'sepChr','|'))
            out+=item
        return out+glyphs(prop(e,'endChr',')'))
    if k=='m':return op('table',*many('mr'))
    if k=='mr':return op('row',*many('e'))
    if k=='eqArr':
        rows=[]
        for row in many('e'):
            cells=[()]
            for token in row:
                if token=='&':cells.append(())
                else:cells[-1]+=(token,)
            rows.append(op('row',*cells))
        return op('table',*rows)
    raise ValueError('unsupported OMML '+k)

def mathml(e):
    k=tag(e)
    if not e.tag.startswith(ML):raise ValueError(e.tag)
    if k in ('annotation','annotation-xml','mspace'):return ()
    if k in ('mo','mi','mn','mtext'):return glyphs(e.text)
    args=[mathml(c) for c in e]
    if k=='mrow' and e.get('class') in ('omml-lin','omml-skw'):
        skew=e.get('class')=='omml-skw'
        if len(args)!=3 or tag(e[1])!='mo' or args[1]!=glyphs('⁄' if skew else '/'):
            raise ValueError('slash operands')
        if skew and any(tag(e[i])!='mpadded' or e[i].get('voffset')!=v for i,v in [(0,'0.3em'),(2,'-0.2em')]):
            raise ValueError('missing skew')
        return op('skw' if skew else 'lin',args[0],args[2])
    if k in ('math','semantics','mrow','mstyle','mpadded','mtd'):return join(args)
    if k=='mfrac':
        return op('bevel' if e.get('bevelled')=='true' else 'nobar' if e.get('linethickness') in ('0','0pt','0px') else 'fraction',*args)
    if k=='mroot':return op('root',*args)
    if k=='msqrt':return op('root',join(args),())
    if k in ('msub','msup','msubsup','munder','mover','munderover'):
        if len(args)!=(3 if k in ('msubsup','munderover') else 2):raise ValueError(k)
        return scripts(args[0],() if k in ('msup','mover') else args[1],
                       () if k in ('msub','munder') else args[-1],k.startswith(('mu','mo')))
    if k=='menclose':return op('enclose:'+e.get('notation','longdiv'),*args)
    if k=='none':return ()
    names={'mtable':'table','mtr':'row','mmultiscripts':'multi','mprescripts':'pre','mphantom':'phantom'}
    if k in names:return op(names[k],*args)
    raise ValueError('unsupported MathML '+k)

def show(tree):
    return ''.join(x if isinstance(x,str) else x[0]+'('+','.join(show(slot) for slot in x[1:])+')' for x in tree)
