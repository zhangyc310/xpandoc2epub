package main

import "testing"

func TestDiscovery(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
	const opf='<package xmlns="http://www.idpf.org/2007/opf"><metadata><meta property="schema:accessModeSufficient">textual</meta><meta property="schema:accessibilityHazard">none</meta><meta property="schema:accessibilityFeature">alternativeText</meta></metadata></package>';
	const out=verifiedMetadata(opf,true,true);
	if(/Sufficient|none|alternativeText/.test(out)|| !['visual','MathML','unknown'].every(v=>out.includes(v))) throw Error(out);
	`)
	if err != nil {
		t.Fatal(err)
	}
}
