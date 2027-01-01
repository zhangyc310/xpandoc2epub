package main

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
)

func TestPublication(t *testing.T) {
	j := new(job)
	j.init()
	for _, bad := range []string{"", "missing#x", "#bad", "javascript:x", "duplicate", "spine", "css"} {
		var buf bytes.Buffer
		w := zip.NewWriter(&buf)
		put := func(name, body string) {
			f, e := w.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Store})
			must(e)
			_, e = f.Write([]byte(body))
			must(e)
		}
		put("mimetype", "application/epub+zip")
		put("META-INF/container.xml", `<container><rootfile full-path="book.opf"/></container>`)
		opf := `<package version="3"><manifest><item properties="nav" media-type="application/xhtml+xml" id="n" href="nav.xhtml"/></manifest><spine><itemref idref="n"/></spine></package>`
		if bad == "spine" {
			opf = strings.Replace(opf, "idref=\"n", "idref=\"bad", 1)
		}
		put("book.opf", opf)
		link, extra := "#x", ""
		switch bad {
		case "duplicate":
			extra = `<b id="x"/>`
		case "css":
			extra = "<style>a{background:url(lost.png)}</style>"
		case "":
		case "spine":
		default:
			link = bad
		}
		put("nav.xhtml", `<html><a id="x" href="`+link+`"/>`+extra+`</html>`)
		must(w.Close())
		j.vm.Set("book", j.vm.NewArrayBuffer(buf.Bytes()))
		_, err := j.vm.RunString("validateBook(new Uint8Array(book),false)")
		if (err == nil) != (bad == "") {
			t.Fatalf("%q %v", bad, err)
		}
	}
}
