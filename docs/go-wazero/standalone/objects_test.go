package main

import "testing"

func TestObjectRun(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
 const sample='<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:o="urn:schemas-microsoft-com:office:office"><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>A</w:t><w:object><o:OLEObject/></w:object><w:t>Z</w:t></w:r></w:p></w:document>';
 const events=[];
 const missing=isolateObjects(sample,events);
 if(events[0]?.code!=="OLE_PREVIEW_MISSING" || !missing.includes("[Embedded object preview unavailable]")) throw Error(missing);
 const output=isolateObjects(sample.replace("<o:OLEObject/>",'<o:OLEObject ProgID="Equation.3"/>'));
 if(output.split("<w:b").length!==4 || !output.includes("A</w:t></w:r>") || !output.includes("</w:object></w:r>") || isolateObjects(output)!==output) throw Error(output);
 `)
	if err != nil {
		t.Fatal(err)
	}
}
