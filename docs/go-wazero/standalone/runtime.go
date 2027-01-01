package main

import (
	"bytes"
	"compress/flate"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"embed"
	"encoding/json"
	"fmt"
	"github.com/dop251/goja"
	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
	"github.com/tetratelabs/wazero/experimental"
	"github.com/tetratelabs/wazero/imports/wasi_snapshot_preview1"
	"golang.org/x/text/encoding/charmap"
	"io"
	"io/fs"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
)

//go:embed assets host.js
var files embed.FS

func must(e error) {
	if e != nil {
		panic(e)
	}
}
func asset(p string) []byte  { b, e := files.ReadFile("assets/" + p); must(e); return b }
func digest(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }
func js(v any) string        { b, e := json.Marshal(v); must(e); return string(b) }
func limited(r io.Reader, limit int64) []byte {
	b, e := io.ReadAll(io.LimitReader(r, limit+1))
	must(e)
	if int64(len(b)) > limit {
		panic("resource budget exceeded")
	}
	return b
}
func local(s string) string {
	s = strings.TrimPrefix(s, "/")
	if s == "" {
		return "."
	}
	if !fs.ValidPath(s) || strings.ContainsAny(s, "\\:") {
		panic("invalid virtual path: " + s)
	}
	return filepath.FromSlash(s)
}

type job struct {
	vm      *goja.Runtime
	dir     string
	root    *os.Root
	ctx     context.Context
	runtime wazero.Runtime
	module  wazero.CompiledModule
}

func (j *job) init() {
	v := goja.New()
	j.vm = v
	v.SetMaxCallStackSize(4096)
	r := j.root
	bind := func(name string, f any) { must(v.Set(name, f)) }
	bind("utf8", func(s string) goja.ArrayBuffer { return v.NewArrayBuffer([]byte(s)) })
	bind("decode", func(b []byte) string { return string(b) })
	bind("decode1252", func(b []byte) string { x, e := charmap.Windows1252.NewDecoder().Bytes(b); must(e); return string(x) })
	bind("log", func(s string) { fmt.Fprint(os.Stderr, s) })
	bind("clean", path.Clean)
	bind("extension", path.Ext)
	bind("parentDir", path.Dir)
	bind("uriPath", func(ref, base string) string {
		u, e := url.Parse(base)
		must(e)
		a, e := u.Parse(ref)
		must(e)
		return a.EscapedPath()
	})
	bind("sha256hex", digest)
	bind("sha1bytes", func(b []byte) goja.ArrayBuffer { x := sha1.Sum(b); return v.NewArrayBuffer(x[:]) })
	bind("readFile", func(p string) goja.ArrayBuffer { b, e := r.ReadFile(local(p)); must(e); return v.NewArrayBuffer(b) })
	bind("writeBytes", func(p string, b []byte) error { return r.WriteFile(local(p), b, 0600) })
	bind("appendBytes", func(p string, b []byte) error {
		f, e := r.OpenFile(local(p), os.O_APPEND|os.O_WRONLY|os.O_CREATE, 0600)
		if e != nil {
			return e
		}
		defer f.Close()
		_, e = f.Write(b)
		return e
	})
	bind("rename", func(a, b string) error { return r.Rename(local(a), local(b)) })
	bind("remove", func(a string) error { return r.RemoveAll(local(a)) })
	bind("mkdir", func(a string) error { return r.MkdirAll(local(a), 0700) })
	bind("copyTree", func(a, b string) error {
		return os.CopyFS(filepath.Join(j.dir, local(b)), os.DirFS(filepath.Join(j.dir, local(a))))
	})
	bind("list", func(p string) string {
		d, e := fs.ReadDir(r.FS(), local(p))
		must(e)
		names := []string{}
		for _, f := range d {
			names = append(names, f.Name())
		}
		return js(names)
	})
	bind("stat", func(p string) int64 {
		f, e := r.Stat(local(p))
		if e != nil {
			return -2
		}
		if f.IsDir() {
			return -1
		}
		return f.Size()
	})
	bind("unzipRaw", func(b []byte) (ret goja.ArrayBuffer, err error) {
		defer func() {
			if e := recover(); e != nil {
				err = fmt.Errorf("%v", e)
			}
		}()
		z := flate.NewReader(bytes.NewReader(b))
		defer z.Close()
		return v.NewArrayBuffer(limited(z, 100<<20)), nil
	})
	bind("emfSVG", j.emf)
	bind("compress", j.compress)
	bind("runStageGo", j.stage)
	bind("userLua", j.userLua)
	host, e := files.ReadFile("host.js")
	must(e)
	_, e = v.RunScript("host.js", string(host))
	must(e)
	_, e = v.RunScript("runtime.js", string(asset("runtime.js")))
	must(e)
}
func (j *job) start(wasm []byte) {
	cfg := wazero.NewRuntimeConfigCompiler().WithCoreFeatures(api.CoreFeaturesV2 | experimental.CoreFeaturesExceptionHandling).WithCloseOnContextDone(true).WithMemoryLimitPages(32768)
	if cache, err := os.UserCacheDir(); err == nil {
		c, e := wazero.NewCompilationCacheWithDir(filepath.Join(cache, "xpandoc-go", "v1.12.0"))
		if e == nil {
			cfg = cfg.WithCompilationCache(c)
		}
	}
	j.runtime = wazero.NewRuntimeWithConfig(j.ctx, cfg)
	_, e := wasi_snapshot_preview1.Instantiate(j.ctx, j.runtime)
	must(e)
	j.module, e = j.runtime.CompileModule(j.ctx, wasm)
	must(e)
}
func (j *job) stage(args []string) map[string]any {
	var log bytes.Buffer
	ctx, cancel := context.WithTimeout(j.ctx, 2*time.Minute)
	defer cancel()
	cfg := wazero.NewModuleConfig().WithName("").WithFSConfig(wazero.NewFSConfig().WithDirMount(filepath.Join(j.dir, "job"), ".")).
		WithArgs(append([]string{"pandoc"}, args...)...).WithStderr(&log).WithStdout(&log).WithSysWalltime().WithSysNanotime().WithRandSource(rand.Reader)
	inst, e := j.runtime.InstantiateModule(ctx, j.module, cfg)
	status := 0
	if e != nil {
		status = 1
		fmt.Fprintln(&log, e)
	} else {
		must(inst.Close(ctx))
	}
	return map[string]any{"status": status, "stderr": log.String()}
}
