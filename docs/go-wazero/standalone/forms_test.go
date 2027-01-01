package main

import "testing"

func TestLegacyFormCache(t *testing.T) {
	j := new(job)
	j.init()
	_, e := j.vm.RunString(`
 const form=(spec,cache="")=>'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:fldChar w:fldCharType="begin"><w:ffData>'+spec+'</w:ffData></w:fldChar></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'+cache+'<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:document>';
 const box='<w:checkBox><w:default w:val="1"/><w:checked w:val="0"/></w:checkBox>';
 const menu='<w:ddList><w:result w:val="1"/><w:listEntry w:val="a"/><w:listEntry w:val="b&amp;c"/></w:ddList>';
 const cached=form(box,'<w:r><w:t>saved</w:t></w:r>');
 if(fillFormCaches(cached,[])!==cached)throw Error("replaced cached result");
 for(const [spec,v] of [[box,"☐"],[menu,"b&amp;c"]]){
 const fixed=fillFormCaches(form(spec),[]);
 if(!fixed.includes(">"+v+"<")||fillFormCaches(fixed,[])!==fixed)throw Error(fixed);
 }
 const errors=[];
 fillFormCaches(form(menu.replace('val="1"','val="9"')),errors);
 if(errors[0].code!=="FORM_RESULT_UNRESOLVED")throw Error("missing warning");
 `)
	if e != nil {
		t.Fatal(e)
	}
}

func TestAcceptedTableRows(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 const input='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:tbl>'+
 '<w:tr><w:trPr><w:del/></w:trPr><w:tc>discard</w:tc></w:tr>'+
 '<w:tr><w:trPr><w:ins/></w:trPr><w:tc>inserted</w:tc></w:tr>'+
 '<w:tr><w:trPr><w:trPrChange><w:trPr><w:del/></w:trPr></w:trPrChange></w:trPr><w:tc>history</w:tc></w:tr>'+
 '<w:tr><w:tc><w:del/>live</w:tc></w:tr></w:tbl></w:document>';
 const log=[];
 const result=acceptRows(input,log);
 if(result.includes('discard')||!['inserted','history','live'].every(v=>result.includes(v))||
    log[0].count!==1||acceptRows(result,log)!==result||log.length!==1)throw Error(result);
 `)
	if err != nil {
		t.Fatal(err)
	}
}

func TestWritingLines(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const line='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">      </w:t></w:r></w:document>';
	if(!preserveUnderlinedBlanks(line).includes("\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0")) throw Error("lost writing line");
	for(const val of ["words","none"]){
	  const plain=line.replace("single",val);
	  if(preserveUnderlinedBlanks(plain)!==plain)throw Error(val);
	}
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestMathAlias(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const xml='<d xmlns:m2="http://schemas.openxmlformats.org/officeDocument/2006/math"><m2:oMath><m2:r><m2:t>m2:text</m2:t></m2:r></m2:oMath></d>';
	const out=canonicalMath(xml);
	if (!out.includes("<m:oMath>") || !out.includes(">m2:text</m:t>")) throw Error(out);
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestCanvasChoice(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 const sample='<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:c="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" xmlns:m="http://schemas.openxmlformats.org/markup-compatibility/2006"><m:AlternateContent><m:Choice Requires="c"><w:drawing><c:wpc/></w:drawing></m:Choice><m:Fallback><w:pict/></m:Fallback></m:AlternateContent></w:r>';
 const fixed=selectCanvas(sample);
 if(!fixed.includes("c:wpc")||fixed.includes("Fallback")||fixed!==selectCanvas(fixed)) throw Error(fixed);
 const unsupported=sample.replace('Requires="c"','Requires="c unknown"');
 if(selectCanvas(unsupported)!==unsupported)throw Error("removed unknown fallback");
 `)
	if err != nil {
		t.Fatal(err)
	}
}

func TestHiddenPicture(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const hidden='<w:r xmlns:w="urn:word"><w:rPr><w:vanish/></w:rPr><w:drawing>private</w:drawing></w:r>';
	const visible=hidden.replace("vanish","vanish w:val='0'");
	if(visiblePictures(hidden).includes("private") || visiblePictures(visible)!==visible) throw Error("visibility");
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestPictureLabels(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const pic='<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:docPr title="map" name="Picture 1"/><graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"/></graphicData></wp:inline>';
	const fixed=pictureLabels(pic,[]);
	if(!fixed.includes('descr="map"') || fixed.includes('title=')) throw Error(fixed);
	const events=[];
	const missing=pictureLabels(pic.replace('title="map"',''),events);
 if (!missing.includes("原稿未提供替代文字")) throw Error(missing);
	if(events[0].code!=="PICTURE_ALT_UNKNOWN") throw Error("missing warning");
	`)
	if err != nil {
		t.Fatal(err)
	}
}

func TestPictureClickRange(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 const xml='<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:r><w:t>left</w:t><w:drawing><wp:anchor><wp:docPr><a:hlinkClick r:id="x"/></wp:docPr><a:graphic><a:graphicData><pic:pic/></a:graphicData></a:graphic></wp:anchor></w:drawing><w:t>right</w:t></w:r></w:p>';
 const ids=new Set(["x"]);
 const out=wrapPictureClicks(xml,ids);
 if(!/left.*<w:hyperlink r:id="x"><w:r><w:drawing>.*<\/w:hyperlink>.*right/.test(out) ||
    wrapPictureClicks(out,ids)!==out || wrapPictureClicks(xml,new Set())!==xml)throw Error(out);
 `)
	if err != nil {
		t.Fatal(err)
	}
}
