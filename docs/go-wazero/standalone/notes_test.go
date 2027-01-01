package main

import "testing"

func TestNoteBox(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 const sample='<w:body xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml"><w:p><w:r><w:pict><v:shape><v:textbox><w:txbxContent><w:p><w:r><w:footnoteReference w:id="9"/></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p></w:body>';
 const out=flowNoteBoxes(sample);
 if(out.includes("pict")||!out.includes('w:id="9"'))throw Error(out);
 const mixed=sample.replace('<w:pict>', '<w:t>keep</w:t><w:pict>');
 if(flowNoteBoxes(mixed)!==mixed)throw Error("mixed anchor");
 `)
	if err != nil {
		t.Fatal(err)
	}
}

func TestNoteMarks(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 const marks=noteMarks('<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnoteReference w:id="7" w:customMarkFollows="1"/><w:t>※</w:t><w:endnoteReference w:id="7" w:customMarkFollows="0"/><w:t>x</w:t></w:r>');
 if(marks.size!==1||marks.get("footnote:7")!=="※")throw Error("custom mark");
 `)
	if err != nil {
		t.Fatal(err)
	}
}

func TestNoteList(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 const blocks=[{t:"Para"},{t:"Para"},{t:"Para"}];
 restoreNoteList(blocks,[null,"1","1"]);
 if(blocks.length!==2||blocks[1].t!=="OrderedList"||blocks[1].c[1].length!==2)throw Error("list grouping");
 restoreNoteList(blocks,["1","1"]);
 if(blocks.length!==2)throw Error("native list");
 `)
	if err != nil {
		t.Fatal(err)
	}
}

func TestPreviewRequest(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 const fake={blocks:["footnote","endnote"].map(k=>({t:"Span",c:[["",["docx-source-note"],[["data-docx-note-kind",k]]],[]]}))};
 globalThis.readBytes=()=>encode(JSON.stringify(fake));
 let result;
 globalThis.writeBytes=(_,b)=>{result=JSON.parse(decode(b))};
 restoreNoteMarks("test",{marks:new Map(),lists:new Map()},true);
 if(result.blocks[0].c[0][2].length!==1||result.blocks[1].c[0][2][1][0]!=="data-xp-preview-request")throw Error("preview scope");
 `)
	if err != nil {
		t.Fatal(err)
	}
}
