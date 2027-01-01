package main

import "testing"

func TestClean(t *testing.T) {
	j := new(job)
	j.init()
	_, e := j.vm.RunString(`
 globalThis.extra={writer:"epub"};
 const raw=s=>({t:"RawInline",c:["html",s]});
 const a=raw('<svg xmlns="http://www.w3.org/2000/svg" onload="bad"><script>bad</script><textPath href="#ok">good</textPath><use href="https://bad"/></svg>');
 extendAST({blocks:[a]},"",[]);
 if(/bad/.test(a.c[1])||!a.c[1].includes("good"))throw Error(a.c[1]);
 const matrix=raw('<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mtable><mtr><mtd><mn>1</mn></mtd></mtr></mtable></math>');
 extendAST({blocks:[matrix]},"",[]);
 if(!matrix.c[1].includes('tabindex="0"')||!matrix.c[1].includes('display:block;max-width:100%;overflow-x:auto')||!matrix.c[1].includes('<mn>1</mn>'))throw Error(matrix.c[1]);
 let rejected=false;
 try{extendAST({blocks:[raw("<math><script/></math>")]},"",[])}catch(e){rejected=true}
 if(!rejected)throw Error("unsafe math");`)
	if e != nil {
		t.Fatal(e)
	}
}

func TestMissingFieldBookmark(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 globalThis.extra={writer:"epub"};
 const ref=(id,cls)=>({t:'Link',c:[['',[cls],[]],[{t:'Str',c:'cached'}],['#'+id,'']]});
 const good=ref('later','docx-field-ref'), bad=ref('missing','docx-field-pageref'), other=ref('missing','plain');
 const events=[];
 extendAST({blocks:[good,bad,other,{t:'Header',c:[1,['later',[],[]],[]]}]},'',events);
 if(good.t!=='Link'||other.t!=='Link'||bad.t!=='Span'||bad.c[1][0].c!=='cached'||
    events.length!==1||events[0].code!=='FIELD_TARGET_MISSING') throw Error('field resolution');
 `)
	if err != nil {
		t.Fatal(err)
	}
}

func TestProseReflow(t *testing.T) {
	j := new(job)
	j.init()
	if _, err := j.vm.RunString(`if (!proseReflowCss.includes("p { overflow-wrap: break-word; }")) throw Error(proseReflowCss)`); err != nil {
		t.Fatal(err)
	}
}

func TestTableScroll(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 globalThis.extra={writer:"epub"};
 const link={t:"Link",c:[["",[],[]],[],["javascript:bad",""]]};
 const tab={t:"Table",c:[["anchor",[],[]],[],[],[],[link],[]]};
 extendAST({blocks:[tab]},"",[]);
 if(tab.t!=="Div" || tab.c[0][2][0][1]!=="max-width:100%;overflow-x:auto" ||
    tab.c[1][0].t!=="Table" || tab.c[1][0].c[0][0]!=="anchor" || link.t!=="Span")
   throw Error(JSON.stringify(tab));`)
	if err != nil {
		t.Fatal(err)
	}
}
