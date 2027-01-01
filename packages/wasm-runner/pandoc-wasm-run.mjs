#!/usr/bin/env node
// pandoc-plus · packages/wasm-runner/pandoc-wasm-run.mjs
// Spawn wasmtime with an argv array. Never search PATH for pandoc.

import fs from 'node:fs';
import path from 'node:path';
import {
  EXIT,
  findWasmtime,
  locateWasmEngine,
  readDistManifest,
  repoRoot,
  runPandocWasm,
  sha256File,
  writeStderrJson,
} from '../conversion-contract/index.mjs';

const HELP = `\
pandoc-wasm-run — 用锁定的 Wasmtime 执行 dist/pandoc.wasm

用法:
  pandoc-wasm-run [--wasm PATH] [--manifest PATH] [--dir DIR] -- [pandoc 参数...]
  pandoc-wasm-run --help

引擎定位（按顺序）:
  1. 显式 --wasm
  2. dist/manifest.json 的 SHA-256 与 wasm 相对路径

不会在 PATH 上寻找名为 pandoc 的可执行文件。
Wasmtime 运行时参数必须出现在 wasm 路径之前，程序参数在其后。

退出码 3: wasmtime 或 pandoc.wasm 缺失 / hash 不匹配。
`;

function fail(code, payload) {
  if (payload.message) {
    process.stderr.write(`${payload.message}\n`);
  }
  writeStderrJson(payload);
  process.exit(code);
}

function flagName(arg) {
  const eq = arg.indexOf('=');
  return eq === -1 ? arg : arg.slice(0, eq);
}

function takeValue(argv, i, arg, name) {
  const eq = arg.indexOf('=');
  if (eq !== -1) {
    const value = arg.slice(eq + 1);
    if (value === '') {
      const err = new Error(`${name} 缺少值`);
      err.exitCode = EXIT.USAGE;
      throw err;
    }
    return { value, next: i + 1 };
  }
  const next = argv[i + 1];
  if (next == null || next.startsWith('-')) {
    const err = new Error(`${name} 缺少值`);
    err.exitCode = EXIT.USAGE;
    throw err;
  }
  return { value: next, next: i + 2 };
}

function parseRunnerArgs(argv) {
  const runtimeFlags = [];
  const programArgs = [];
  let wasm = null;
  let manifestPath = null;
  let workDir = null;
  let help = false;
  let i = 0;
  let passthrough = false;

  while (i < argv.length) {
    const arg = argv[i];
    if (passthrough) {
      programArgs.push(arg);
      i += 1;
      continue;
    }
    if (arg === '--') {
      passthrough = true;
      i += 1;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      help = true;
      i += 1;
      continue;
    }

    const name = flagName(arg);
    if (name === '--wasm') {
      const { value, next } = takeValue(argv, i, arg, '--wasm');
      wasm = value;
      i = next;
      continue;
    }
    if (name === '--manifest') {
      const { value, next } = takeValue(argv, i, arg, '--manifest');
      manifestPath = value;
      i = next;
      continue;
    }
    if (name === '--dir') {
      const { value, next } = takeValue(argv, i, arg, '--dir');
      const hostPart = value.includes('::') ? value.split('::')[0] : value;
      workDir = path.resolve(hostPart);
      const mapped = value.includes('::') ? value : `${workDir}::.`;
      runtimeFlags.push(`--dir=${mapped}`);
      i = next;
      continue;
    }

    if (arg.startsWith('-')) {
      const err = new Error(`未知 Runner 参数: ${arg}（程序参数请放在 -- 之后）`);
      err.exitCode = EXIT.USAGE;
      throw err;
    }

    passthrough = true;
    programArgs.push(arg);
    i += 1;
  }

  return { wasm, manifestPath, runtimeFlags, programArgs, workDir, help };
}

function loadManifest(root, manifestPath) {
  if (manifestPath) {
    const abs = path.resolve(manifestPath);
    if (!fs.existsSync(abs)) {
      return { path: abs, data: null, missing: true };
    }
    return { path: abs, data: JSON.parse(fs.readFileSync(abs, 'utf8')), missing: false };
  }
  const data = readDistManifest(root);
  return { path: path.join(root, 'dist', 'manifest.json'), data, missing: !data };
}

function main(argv) {
  let parsed;
  try {
    parsed = parseRunnerArgs(argv);
  } catch (err) {
    fail(err.exitCode || EXIT.USAGE, {
      code: 'USAGE',
      severity: 'error',
      stage: 'runner',
      action: 'refused',
      message: err.message,
    });
  }

  if (parsed.help) {
    process.stdout.write(`${HELP}\n`);
    process.exit(EXIT.OK);
  }

  const root = repoRoot();
  const located = locateWasmEngine({ wasm: parsed.wasm, root });
  const wasmPath = located.wasmPath;
  const { data: manifest, path: manPath, missing } = loadManifest(root, parsed.manifestPath);

  const wasmtime = findWasmtime();
  const wasmExists = fs.existsSync(wasmPath);

  if (!wasmtime || !wasmExists) {
    const reasons = [];
    if (!wasmtime) reasons.push('wasmtime 不在 PATH（这是运行时，不是 pandoc 回退）');
    if (!wasmExists) reasons.push(`缺少 wasm 文件: ${wasmPath}`);
    fail(EXIT.ENGINE, {
      code: 'ENGINE_RUNTIME_INCOMPATIBLE',
      severity: 'error',
      stage: 'runner',
      action: 'refused',
      message: reasons.join('；'),
      wasmPath,
      wasmtime: wasmtime || null,
      manifestPath: manPath,
      searchedPathForPandoc: false,
      note: '不会使用 PATH 上的 pandoc。',
    });
  }

  if (missing || !manifest || !manifest.sha256) {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_MANIFEST_INCOMPLETE',
      severity: 'error',
      stage: 'runner',
      action: 'refused',
      message: `需要 dist/manifest.json 中的 SHA-256 才能启动（${manPath}）`,
      wasmPath,
    });
  }

  const actual = sha256File(wasmPath);
  if (actual !== manifest.sha256) {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_HASH_MISMATCH',
      severity: 'error',
      stage: 'runner',
      action: 'refused',
      message: `WASM SHA-256 ${actual} 与 manifest ${manifest.sha256} 不一致`,
      wasmPath,
    });
  }

  // Runtime flags before `--` and wasm path; guest args after. No shell.
  const result = runPandocWasm({
    wasmPath,
    wasmtime,
    guestArgs: parsed.programArgs,
    workDir: parsed.workDir,
    extraRuntimeFlags: parsed.runtimeFlags,
    stdio: 'inherit',
  });

  if (result.error) {
    fail(EXIT.ENGINE, {
      code: 'ENGINE_SPAWN_FAILED',
      severity: 'error',
      stage: 'runner',
      action: 'refused',
      message: result.error.message,
      wasmPath,
      wasmtime,
    });
  }

  process.exit(result.status == null ? EXIT.ENGINE : result.status);
}

main(process.argv.slice(2));
