package main

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"math"
	"os"
	"path"
	"strings"
	"time"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
	"github.com/tetratelabs/wazero/experimental/table"
	"github.com/tetratelabs/wazero/imports/wasi_snapshot_preview1"
	"golang.org/x/image/draw"
)

// Match the site's size, quality and savings thresholds. Never change an alpha PNG to JPEG.
func (j *job) compress(p string) (result string) {
	event := obj{"path": p}
	defer func() {
		if e := recover(); e != nil {
			result = js(obj{"path": p, "code": "IMAGE_COMPRESSION_FAILED", "severity": "warning", "message": fmt.Sprint(e)})
		}
	}()
	key := local(p)
	if !strings.HasPrefix(p, "assets/") {
		panic("invalid media path")
	}
	b, e := j.root.ReadFile("job/" + key)
	must(e)
	if len(b) < 512*1024 {
		return js(event)
	}
	c, kind, e := image.DecodeConfig(bytes.NewReader(b))
	must(e)
	if int64(c.Width)*int64(c.Height) > 40_000_000 {
		panic("pixel budget exceeded")
	}
	if kind == "png" && bytes.Contains(b, []byte("acTL")) {
		return js(event)
	}
	img, _, e := image.Decode(bytes.NewReader(b))
	must(e)
	scale := math.Min(1, 2560/float64(max(c.Width, c.Height)))
	w, h := max(1, int(math.Round(float64(c.Width)*scale))), max(1, int(math.Round(float64(c.Height)*scale)))
	out := image.NewNRGBA(image.Rect(0, 0, w, h))
	draw.ApproxBiLinear.Scale(out, out.Bounds(), img, img.Bounds(), draw.Src, nil)
	var dst bytes.Buffer
	target := p
	if out.Opaque() {
		must(jpeg.Encode(&dst, out, &jpeg.Options{Quality: 85}))
		if kind == "png" {
			target += ".jpg"
			for i := 1; ; i++ {
				_, e := j.root.Stat("job/" + local(target))
				if os.IsNotExist(e) {
					break
				}
				must(e)
				target = fmt.Sprintf("%s-%d.jpg", p, i)
			}
		}
	} else {
		must(png.Encode(&dst, out))
	}
	if dst.Len()*100 >= len(b)*92 {
		return js(event)
	}
	j.put(path.Join("job", target), dst.Bytes())
	return js(obj{"code": "IMAGE_COMPRESSED", "severity": "info", "path": target, "saved": len(b) - dst.Len(), "width": w, "height": h})
}

// Emscripten's invoke_* imports dispatch through the module's own function table.
// No guest directory is mounted. Unsupported syscalls never reach the host.
func (j *job) emf(b []byte) (svg string, err error) {
	defer func() {
		if x := recover(); x != nil {
			err = fmt.Errorf("EMF: %v", x)
		}
	}()
	ctx, cancel := context.WithTimeout(j.ctx, 15*time.Second)
	defer cancel()
	r := wazero.NewRuntimeWithConfig(ctx, wazero.NewRuntimeConfig().WithCloseOnContextDone(true).WithMemoryLimitPages(4096))
	defer r.Close(ctx)
	_, e := wasi_snapshot_preview1.Instantiate(ctx, r)
	must(e)
	m, e := r.CompileModule(ctx, asset("emf.wasm"))
	must(e)
	env := r.NewHostModuleBuilder("env")
	for _, def := range m.ImportedFunctions() {
		mod, name, _ := def.Import()
		if mod != "env" {
			continue
		}
		params, results := def.ParamTypes(), def.ResultTypes()
		env.NewFunctionBuilder().WithGoModuleFunction(api.GoModuleFunc(func(ctx context.Context, mod api.Module, s []uint64) {
			switch {
			case strings.HasPrefix(name, "invoke_"):
				f := table.LookupFunction(mod, 0, uint32(s[0]), params[1:], results)
				ret, e := f.Call(ctx, s[1:len(params)]...)
				must(e)
				copy(s, ret)
			case name == "emscripten_resize_heap":
				mem := mod.Memory()
				pages := (s[0] + 65535) / 65536
				cur := uint64(mem.Size()) / 65536
				ok := true
				if pages > cur {
					_, ok = mem.Grow(uint32(pages - cur))
				}
				s[0] = 0
				if ok {
					s[0] = 1
				}
			case strings.HasPrefix(name, "__syscall_") || name == "_mmap_js" || name == "_munmap_js":
				s[0] = 0xffffffda
			default:
				panic(name)
			}
		}), params, results).Export(name)
	}
	_, e = env.Instantiate(ctx)
	must(e)
	inst, e := r.InstantiateModule(ctx, m, wazero.NewModuleConfig())
	must(e)
	call := func(name string, args ...uint64) uint64 {
		v, e := inst.ExportedFunction(name).Call(ctx, args...)
		must(e)
		if len(v) > 0 {
			return v[0]
		}
		return 0
	}
	call("emscripten_stack_init")
	call("__wasm_call_ctors")
	in, ptr, size := call("malloc", uint64(len(b)+1)), call("malloc", 4), call("malloc", 4)
	mem := inst.Memory()
	if in == 0 || ptr == 0 || size == 0 || !mem.Write(uint32(in), append(bytes.Clone(b), 0)) || call("convert", in, uint64(len(b)), 96, ptr, size) != 0 {
		return "", fmt.Errorf("EMF conversion failed")
	}
	start, ok := mem.ReadUint32Le(uint32(ptr))
	n, valid := mem.ReadUint32Le(uint32(size))
	if !ok || !valid || start == 0 || n == 0 || n > 16<<20 {
		return "", fmt.Errorf("invalid EMF output")
	}
	data, ok := mem.Read(start, n)
	if !ok {
		return "", fmt.Errorf("invalid EMF bounds")
	}
	return string(data), nil
}
