package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/dop251/goja"
	"image"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type obj = map[string]any

func str(o obj, key string) string { v, _ := o[key].(string); return v }
func load(p string, max int64) []byte {
	f, e := os.Open(p)
	must(e)
	defer f.Close()
	return limited(f, max)
}
func (j *job) put(p string, b []byte) {
	must(j.root.MkdirAll(filepath.Dir(p), 0700))
	must(j.root.WriteFile(p, b, 0600))
}
func (j *job) tree(src, dst string) {
	s, e := fs.Sub(files, "assets/"+src)
	must(e)
	must(os.CopyFS(filepath.Join(j.dir, dst), s))
}
func parseExtra(args []string) ([]string, obj) {
	rest := []string{}
	extra := obj{"bibs": []string{}, "lua": []string{}}
	for i := 0; i < len(args); i++ {
		a := args[i]
		if a == "--" {
			rest = append(rest, args[i:]...)
			break
		}
		key, val, eq := strings.Cut(a, "=")
		switch key {
		case "--embed-fonts", "--compress-images", "--citeproc":
			if eq && val != "true" && val != "false" {
				panic("expected boolean")
			}
			extra[map[string]string{"--embed-fonts": "fonts", "--compress-images": "compress", "--citeproc": "cite"}[key]] = val != "false"
		case "--bibliography", "--csl", "--user-lua", "--cover":
			if !eq {
				i++
				if i >= len(args) {
					panic("missing attachment")
				}
				val = args[i]
			}
			if val == "" {
				panic("empty attachment")
			}
			if key == "--cover" {
				if extra["cover"] != nil {
					panic("duplicate cover")
				}
				extra["cover"] = val
			} else if key == "--user-lua" {
				extra["lua"] = append(extra["lua"].([]string), val)
			} else if key == "--csl" {
				extra["csl"] = val
			} else {
				extra["bibs"] = append(extra["bibs"].([]string), val)
			}
		default:
			rest = append(rest, a)
		}
	}
	if len(extra["bibs"].([]string)) > 0 || extra["csl"] != nil {
		extra["cite"] = true
	}
	return rest, extra
}
func (j *job) attachments(extra obj) {
	left := int64(32 << 20)
	get := func(p string) []byte { b := load(p, min(left, 8<<20)); left -= int64(len(b)); return b }
	if p := str(extra, "cover"); p != "" {
		b := get(p)
		cfg, kind, err := image.DecodeConfig(bytes.NewReader(b))
		if err != nil || (kind != "png" && kind != "jpeg") || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 24000000/cfg.Height {
			panic("COVER_INVALID: expected PNG/JPEG up to 24 MP")
		}
		if _, _, err = image.Decode(bytes.NewReader(b)); err != nil {
			panic("COVER_INVALID")
		}
		name := "cover." + map[string]string{"png": "png", "jpeg": "jpg"}[kind]
		j.put("job/"+name, b)
		extra["cover"] = name
	}
	scripts := extra["lua"].([]string)
	if len(scripts) > 16 {
		panic("too many Lua filters")
	}
	for i, p := range scripts {
		name := fmt.Sprintf("filter-%02d.lua", i)
		j.put("lua/"+name, get(p))
		scripts[i] = name
	}
	if extra["cite"] != true {
		return
	}
	style := asset("default.csl")
	if p := str(extra, "csl"); p != "" {
		style = get(p)
	}
	j.put("job/style.csl", style)
	for i, p := range extra["bibs"].([]string) {
		ext := strings.ToLower(filepath.Ext(p))
		switch ext {
		case ".bib", ".bibtex", ".biblatex", ".json":
		default:
			panic("unsupported bibliography")
		}
		name := fmt.Sprintf("bibliography-%d%s", i, ext)
		j.put("job/"+name, get(p))
		extra["bibs"].([]string)[i] = name
	}
}

// Also bound actual inflation and check CRCs, independently of CLI metadata checks.
func verifyZip(b []byte) {
	z, e := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	must(e)
	if len(z.File) > 10000 {
		panic("ZIP_LIMIT")
	}
	left := int64(512 << 20)
	for _, f := range z.File {
		n := strings.TrimSuffix(f.Name, "/")
		if !fs.ValidPath(n) || strings.ContainsAny(n, "\\:") || f.Flags&1 != 0 || f.Mode()&os.ModeSymlink != 0 {
			panic("unsafe ZIP entry")
		}
		budget := left
		xml := strings.HasSuffix(strings.ToLower(n), ".xml") || strings.HasSuffix(strings.ToLower(n), ".rels")
		if xml && budget > 64<<20 {
			budget = 64 << 20
		}
		if f.UncompressedSize64 > uint64(budget) {
			panic("ZIP_LIMIT")
		}
		r, e := f.Open()
		must(e)
		if xml {
			data := limited(r, budget)
			if bytes.Contains(data, []byte("<!DOCTYPE")) || bytes.Contains(data, []byte("<!ENTITY")) {
				panic("XML_DTD_ENTITY")
			}
		} else {
			size, e := io.Copy(io.Discard, io.LimitReader(r, budget+1))
			must(e)
			if size > budget {
				panic("ZIP_LIMIT")
			}
		}
		must(r.Close())
		left -= int64(f.UncompressedSize64)
	}
}
func stRegular(p string) bool { st, e := os.Stat(p); return e == nil && st.Mode().IsRegular() }
func samePath(a, b string) bool {
	if a == b {
		return true
	}
	x, e := os.Stat(a)
	if e != nil {
		return false
	}
	y, e := os.Stat(b)
	return e == nil && os.SameFile(x, y)
}
func publish(src, dst string) {
	must(os.MkdirAll(filepath.Dir(dst), 0700))
	f, e := os.CreateTemp(filepath.Dir(dst), ".xpandoc-*")
	must(e)
	defer os.Remove(f.Name())
	defer f.Close()
	in, e := os.Open(src)
	must(e)
	defer in.Close()
	_, e = io.Copy(f, in)
	must(e)
	must(f.Close())
	must(os.Rename(f.Name(), dst))
}
func copyResults(src, dst, input string) {
	if info, e := os.Lstat(dst); e == nil && info.Mode()&os.ModeSymlink != 0 {
		panic("refusing output directory symlink")
	}
	entries, e := os.ReadDir(src)
	must(e)
	for _, x := range entries {
		target := filepath.Join(dst, x.Name())
		if samePath(target, input) {
			panic("refusing to overwrite input")
		}
		p := filepath.Join(src, x.Name())
		if x.IsDir() {
			copyResults(p, target, input)
		} else {
			publish(p, target)
		}
	}
}
func execute(args []string) (code int) {
	code = 2
	defer func() {
		if e := recover(); e != nil {
			if code == 0 {
				code = 5
			}
			fmt.Fprintln(os.Stderr, e)
		}
	}()
	dir, e := os.MkdirTemp("", "xpandoc-")
	must(e)
	defer os.RemoveAll(dir)
	root, e := os.OpenRoot(dir)
	must(e)
	defer root.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	j := job{root: root, dir: dir, ctx: ctx}
	j.init()
	v := j.vm
	stop := context.AfterFunc(ctx, func() { v.Interrupt("conversion timeout") })
	defer stop()
	args, extra := parseExtra(args)
	parsed, e := v.RunString("parseCLI(" + js(js(args)) + ")")
	must(e)
	var o obj
	must(json.Unmarshal([]byte(parsed.String()), &o))
	if o["help"] == true {
		fmt.Println(string(asset("help.txt")))
		return 0
	}
	if o["version"] == true {
		fmt.Println("xpandoc Go / wazero 1.12.0 / Pandoc 3.13")
		return 0
	}
	if str(o, "input") == "" || str(o, "output") == "" {
		panic("usage: xpandoc input.docx -o book.epub")
	}
	in, e := filepath.Abs(str(o, "input"))
	must(e)
	out, e := filepath.Abs(str(o, "output"))
	must(e)
	if !stRegular(in) {
		code = 4
		panic("INPUT_MISSING")
	}
	if samePath(out, in) {
		panic("output is input")
	}
	ext := strings.ToLower(filepath.Ext(out))
	if str(o, "to") == "" {
		o["to"] = map[string]string{".epub": "epub3", ".htm": "html5", ".html": "html5", ".xhtml": "html5", ".json": "json"}[ext]
	}
	if str(o, "to") == "" {
		panic("specify -t")
	}
	if extra["cover"] != nil && !strings.HasPrefix(str(o, "to"), "epub") {
		panic("cover requires EPUB")
	}
	if extra["fonts"] == true && !strings.HasPrefix(str(o, "to"), "epub") {
		panic("font embedding requires EPUB")
	}
	if from := str(o, "from"); from != "" && from != "docx" && !strings.HasPrefix(from, "docx+") && !strings.HasPrefix(from, "docx-") {
		panic("expected DOCX reader")
	}
	if str(o, "engine") != "wasm" {
		code = 3
		panic("ENGINE_NATIVE_NOT_ACCEPTANCE")
	}
	if p := str(o, "profile"); strings.HasSuffix(p, ".yaml") || strings.HasSuffix(p, ".yml") || strings.ContainsAny(p, "/\\") {
		j.put("custom.yaml", load(p, 1<<20))
		o["profile"] = "/custom.yaml"
	}
	code = 3
	wasm := asset("dist/pandoc.wasm")
	var manifest obj
	must(json.Unmarshal(asset("dist/manifest.json"), &manifest))
	if p := str(o, "wasm"); p != "" {
		wasm = load(p, 128<<20)
	}
	hash := digest(wasm)
	if hash != manifest["sha256"] {
		panic("WASM hash mismatch")
	}
	code = 4
	st, e := os.Stat(in)
	must(e)
	if st.Size() > 100<<20 {
		code = 7
		panic("INPUT_SIZE_LIMIT")
	}
	data := load(in, 100<<20)
	inputHash := digest(data)
	o["input"] = "/input/" + filepath.Base(in)
	o["output"] = "/output/" + filepath.Base(out)
	j.put(local(str(o, "input")), data)
	j.tree("profiles", "profiles")
	j.tree("filters", "filters")
	j.tree("translations", "job/translations")
	j.attachments(extra)
	report := str(o, "report")
	if report != "" {
		report, e = filepath.Abs(report)
		must(e)
		o["report"] = "/report"
		if strings.HasSuffix(report, ".json") {
			o["report"] = "/report/" + filepath.Base(report)
			report = filepath.Dir(report)
		}
	}
	code = 5
	must(v.Set("verifyInput", func() { verifyZip(data); j.start(wasm) }))
	defer func() {
		if j.runtime != nil {
			j.runtime.Close(ctx)
		}
	}()
	fn, _ := goja.AssertFunction(v.Get("convert"))
	_, err := fn(goja.Undefined(), v.ToValue(js(o)), v.ToValue(js(extra)), v.ToValue(hash))
	if err != nil {
		if ex, ok := err.(*goja.Exception); ok {
			ob := ex.Value().ToObject(v)
			if x := ob.Get("exitCode"); x != nil && x.ToInteger() > 0 {
				code = int(x.ToInteger())
			}
		}
		fmt.Fprintln(os.Stderr, err)
	}
	if digest(load(in, 100<<20)) != inputHash {
		panic("SOURCE_MUTATED")
	}
	if report != "" {
		d := filepath.Join(dir, "report")
		if err != nil {
			if _, e := os.Stat(d); e != nil {
				must(os.MkdirAll(d, 0700))
				p := filepath.Join(d, "diagnostics.json")
				if strings.HasSuffix(str(o, "report"), ".json") {
					p = filepath.Join(d, filepath.Base(str(o, "report")))
				}
				must(os.WriteFile(p, []byte(js(obj{"ok": false, "error": err.Error(), "exitCode": code})), 0600))
			}
		}
		if rel, e := filepath.Rel(report, out); e == nil && filepath.IsLocal(rel) && stRegular(filepath.Join(d, rel)) {
			code = 6
			panic("report conflicts with output")
		}
		copyResults(d, report, in)
	}
	if err != nil {
		return code
	}
	code = 6
	copyResults(filepath.Join(dir, "output"), filepath.Dir(out), in)
	return 0
}
func main() { os.Exit(execute(os.Args[1:])) }
