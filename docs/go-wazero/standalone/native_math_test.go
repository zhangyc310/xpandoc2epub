package main

import "testing"

func TestNativePre(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const src='<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:sPre><m:sub>i</m:sub><m:sup>n</m:sup><m:e>x</m:e></m:sPre></m:oMath>'
	const ml='<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow><msubsup><mi/><mi>i</mi><mi>n</mi></msubsup><mi>x</mi></mrow></math>';
	if(!repairNativeMath(src,ml).includes("mprescripts"))throw Error("missing prescripts");
	const other=ml.replace(">x<",">y<");
	if(repairNativeMath(src,other)!==other)throw Error("wrong base");
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestExplicitLimits(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const src='<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:nary><m:naryPr><m:limLoc m:val="undOvr"/></m:naryPr><m:sub>0</m:sub><m:sup>1</m:sup></m:nary></m:oMath>';
	const ml='<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow><msubsup><mo>∫</mo><mn>0</mn><mn>1</mn></msubsup><mi>x</mi></mrow></math>';
	if(!repairNativeMath(src,ml).includes("munderover"))throw Error("limits");
	if(repairNativeMath(src.replace("undOvr","subSup"),ml)!==ml)throw Error("unwanted move");
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestNativeFractionStyle(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const src='<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:f><m:fPr><m:type m:val="skw"/></m:fPr><m:num>3</m:num><m:den>8</m:den></m:f></m:oMath>';
	const ml='<math xmlns="http://www.w3.org/1998/Math/MathML"><mfrac><mn>3</mn><mn>8</mn></mfrac></math>';
	const skew=repairNativeMath(src,ml);
	if(!skew.includes('⁄') || !skew.includes('voffset'))throw Error("missing bevel");
	const linear=repairNativeMath(src.replace("skw","lin"),ml);
	if(!linear.includes('>/</mo>') || linear.includes('voffset'))throw Error("linear");
	if(!repairNativeMath(src.replace("skw","noBar"),ml).includes('linethickness="0"'))throw Error("missing noBar");
	if(repairNativeMath(src.replace(">8<",">7<"),ml)!==ml)throw Error("changed unrelated fraction");
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestMultiplePre(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const pre='<m:sPre><m:sub>i</m:sub><m:sup/><m:e>x</m:e></m:sPre>';
	const src='<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">'+pre+'<m:r>+</m:r>'+pre+'</m:oMath>';
	const pair='<msubsup><mi/><mi>i</mi><mrow/></msubsup><mi>x</mi>';
	const ml='<math xmlns="http://www.w3.org/1998/Math/MathML"><mrow>'+pair+pair.replace('<mi/>','<mo>+</mo>')+'</mrow></math>';
	const out=repairNativeMath(src,ml);
	if(!out.includes('</mmultiscripts><mo>+</mo><mmultiscripts>') || !out.includes('<none'))throw Error(out);
	if(repairNativeMath(src.replace("+","-"),ml)!==ml)throw Error("separator");
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestMathReflowCSS(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	for(const rule of ["max-width:100%", "overflow-x:auto", "padding-block:0.35em", ":not(.legacy-math"])
	  if(!mathReflowCss.includes(rule))throw Error(rule);
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestEquationNumberRow(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	for(const rule of ["math:only-child", "nth-child(2):last-child", "minmax(0,1fr) auto", "position:static", "transform:none"])
	  if(!mathReflowCss.includes(rule))throw Error(rule);
	`)
	if err != nil {
		t.Fatal(err)
	}
}
