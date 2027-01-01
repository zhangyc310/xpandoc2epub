"""Map runs to spine text without using formatting as a matching signal."""
from collections import defaultdict
from itertools import groupby
from difflib import SequenceMatcher
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from word import W

def norm(s):
    return re.sub(r'\s+','',s)

def mapping(a,b):
    return {i+k:j+k for i,j,n in SequenceMatcher(None,a,b,autojunk=False).get_matching_blocks()
            for k in range(n)}

def agreed(a,b):
    f=mapping(a,b)
    rev=mapping(a[::-1],b[::-1])
    return {i:j for i,j in f.items() if rev.get(len(a)-1-i)==len(b)-1-j}

def source(path,runs):
    with ZipFile(path) as z:
        body=ET.fromstring(z.read('word/document.xml')).find(W+'body')
    parent={ch:p for p in body.iter() for ch in p}
    def chain(el):
        while el in parent:
            el=parent[el]
            yield el
    index={r['id']:r for r in runs}
    groups=defaultdict(list)
    meta={}
    xml_order={e:i for i,e in enumerate(body.iter())}
    for n,p in enumerate(body.iter(W+'p'),1):
        for j,r in enumerate(p.iter(W+'r'),1):
            key=f'p{n}/r{j}'
            if key not in index:continue
            anc=list(chain(r))
            tags=[e.tag.split('}')[-1] for e in anc]
            ruby=next((e for e in anc if e.tag==W+'ruby'),None)
            info=dict(rank=(xml_order[ruby if ruby is not None else r],int('rt' in tags),j),
                      p=n,rt='rt' in tags,box='txbxContent' in tags,
                      fallback='Fallback' in tags,token=norm(index[key]['text']))
            meta[key]=info
            groups[n].append((key,ruby))
    ordered=[]
    for items in groups.values():
        # Word stores rt before rubyBase. XHTML displays base followed by rt.
        for ruby,group in groupby(items,key=lambda x:x[1]):
            ids=[k for k,_ in group]
            if ruby is not None:ids.sort(key=lambda k:meta[k]['rt'])
            ordered.extend(ids)
    return ordered,meta

class Book:
    def __init__(self,rows,order,meta):
        self.raw=''.join(x['text'] for x in rows)
        self.text=norm(self.raw)
        self.offset=[i for i,c in enumerate(self.raw) if not c.isspace()]
        self.nodes=[x for x in rows for c in x['text']]
        self.blocks=defaultdict(list)
        self.at={}
        groups=defaultdict(list)
        for j,i in enumerate(self.offset):
            x=self.nodes[i]
            groups[x['file'],x['block']].append(j)
        for indexes in groups.values():
            if indexes[-1]-indexes[0]+1==len(indexes):
                self.blocks[self.text[indexes[0]:indexes[-1]+1]].append(indexes[0])
        self.paras=defaultdict(list)
        for k in order:
            self.paras[meta[k]['p']].append(k)
        string=''.join(meta[k]['token'] for k in order)
        self.match=agreed(string,self.text)
        starts=defaultdict(list)
        for p,ids in self.paras.items():
            starts[''.join(meta[k]['token'] for k in ids)].append(p)
        i=0
        for para,ids in self.paras.items():
            token=''.join(meta[k]['token'] for k in ids)
            candidates=self.blocks.get(token,[])
            shift=0
            for k in ids:
                info=meta[k];v=info['token'];n=len(v)
                if n and not info['fallback']:
                    pos=None
                    if candidates and len(candidates)==len(starts[token]):
                        pos=candidates[starts[token].index(para)]+shift
                        method='block' if len(candidates)==1 else 'ordered-block'
                    elif candidates:
                        # A longest match can silently choose one of two duplicate blocks.
                        # Conflicting counts require a structural resolver.
                        pass
                    elif token and string.count(token)==self.text.count(token)==1:
                        pos=self.text.index(token)+shift
                        method='paragraph'
                    elif i in self.match and all(self.match.get(i+j)==self.match[i]+j for j in range(n)):
                        pos=self.match[i]
                        method='bidirectional'
                    if pos is not None and self.text[pos:pos+n]==v:
                        self.at[k]=(self.offset[pos],self.offset[pos+n-1]+1,method)
                shift+=n;i+=n
        for ids in self.paras.values():
            for j,k in enumerate(ids):
                if meta[k]['token']:continue
                prev=self.at.get(ids[j-1]) if j else None
                following=self.at.get(ids[j+1]) if j+1<len(ids) else None
                if prev and following and prev[1]<following[0] and self.raw[prev[1]:following[0]].isspace():
                    self.at[k]=(prev[1],following[0],'gap')
                elif prev and (s:=re.match('[ \u00a0]+',self.raw[prev[1]:])):
                    self.at[k]=(prev[1],prev[1]+len(s[0]),'after')
                elif following and (s:=re.search('[ \u00a0]+$',self.raw[:following[0]])):
                    self.at[k]=(s.start(),following[0],'before')

    def location(self,k):
        if k not in self.at:return ''
        i,j,method=self.at[k]
        x=self.nodes[i]
        return f"{x['file']}#{x['block']}@{i}-{j}:{method}"

    def objects(self,meta):
        spaces=defaultdict(list)
        for i,node in enumerate(self.nodes):
            spaces[node['file'],node['block']].append(i)
        gaps=[]
        for group in spaces.values():
            if not all(self.raw[i]==' ' for i in group):continue
            ranges=[]
            for i in group:
                if ranges and self.nodes[i] is self.nodes[i-1]:ranges[-1][1]=i+1
                else:ranges.append([i,i+1])
            gaps.append(ranges)
        source=[ids for ids in self.paras.values() if all(not meta[k]['token'] for k in ids)]
        if list(map(len,source))!=list(map(len,gaps)):return
        for ids,ranges in zip(source,gaps):
            for k,(a,b) in zip(ids,ranges):self.at[k]=(a,b,'object-gap')

    def fields(self,meta):
        key=lambda i:(self.nodes[i]['file'],self.nodes[i]['block'])
        groups=[list(g) for _,g in groupby(range(len(self.raw)),key)]
        for p in [*range(4,10),*range(130,137)]:
            ids=self.paras[p]
            title=''.join(meta[k]['token'] for k in ids[:-1])
            choices=[]
            for group in groups:
                links=[i for i in group if self.nodes[i].get('href')]
                if not links:continue
                if p<10:
                    if norm(''.join(self.raw[i] for i in links))!=title:continue
                elif norm(self.raw[group[0]:links[0]])!=title:continue
                choices.append((group,links))
            if len(choices)!=1:raise ValueError((p,title,len(choices)))
            group,links=choices[0]
            offsets=[i for i in group if not self.raw[i].isspace()]
            for k in ids[:-1]:
                n=len(meta[k]['token'])
                self.at[k]=(offsets[0],offsets[n-1]+1,'field-label')
                offsets=offsets[n:]
            self.at[ids[-1]]=(links[0],links[-1]+1,'page-link')


def check_order(book,ids,meta):
    # Real XML position accounts for anchored drawings inside a paragraph.
    # Ruby base precedes rt in XHTML. Field links and alternate fallbacks
    # intentionally reuse the location of the primary text.
    last=0
    for k in sorted(set(ids),key=lambda k:meta[k]['rank']):
        a,b,method=book.at[k]
        if method in ('fallback','page-link'):continue
        if a<last or a>=b:raise ValueError(('order or overlap',k,last,a,b))
        last=b
