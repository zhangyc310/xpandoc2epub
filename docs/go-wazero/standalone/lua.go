package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"fmt"
	"github.com/tetratelabs/wazero"
	"path/filepath"
	"time"
)

type boundedOutput struct {
	bytes.Buffer
	limit int
}

func (b *boundedOutput) Write(p []byte) (int, error) {
	if len(p) > b.limit-b.Len() {
		return 0, fmt.Errorf("Lua output limit")
	}
	return b.Buffer.Write(p)
}

// Run all filters in one Pandoc invocation with only the supplied scripts visible.
func (j *job) userLua(names []string, input string) (string, error) {
	ctx, cancel := context.WithTimeout(j.ctx, time.Minute)
	defer cancel()
	args := []string{"pandoc", "-f", "json", "-t", "json"}
	for _, name := range names {
		args = append(args, "--lua-filter="+name)
	}
	out, log := &boundedOutput{limit: 128 << 20}, &boundedOutput{limit: 1 << 20}
	cfg := wazero.NewModuleConfig().WithName("").WithArgs(args...).WithFSConfig(wazero.NewFSConfig().WithReadOnlyDirMount(filepath.Join(j.dir, "lua"), ".")).
		WithStdin(bytes.NewBufferString(input)).WithStdout(out).WithStderr(log).WithSysWalltime().WithSysNanotime().WithRandSource(rand.Reader)
	inst, err := j.runtime.InstantiateModule(ctx, j.module, cfg)
	if err != nil {
		return "", fmt.Errorf("USER_LUA_FAILED %w %s", err, log.String())
	}
	defer inst.Close(ctx)
	return out.String(), nil
}
