package main

import "testing"

func TestPublicationDefaults(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
      const m={lang:{t:"MetaString",c:"de"}};
      publicationDefaults(m,'<coreProperties xmlns="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:d="http://purl.org/dc/elements/1.1/"><d:language>fr</d:language><d:description>A &amp; B</d:description><d:identifier>urn:a</d:identifier><lastModifiedBy>hidden</lastModifiedBy></coreProperties>');
      if(m.lang.c!=="de" || m.description.c!=="A & B" || m.identifier.c!=="urn:a" || Object.keys(m).length!==3) throw Error(JSON.stringify(m));
    `)
	if err != nil {
		t.Fatal(err)
	}
}

func TestExplicitRunLanguage(t *testing.T) {
	j := new(job)
	j.init()
	_, err := j.vm.RunString(`
      const pairs=[["data-docx-lang","ja-JP"]], span={t:"Span",c:[["",[],pairs],[]]};
      if (!runLanguage([span]) || runLanguage([span]) || Object.fromEntries(pairs).lang!=="ja-JP") throw Error("language");
    `)
	if err != nil {
		t.Fatal(err)
	}
}
