#!/usr/bin/env node
// Probe locked wasmtime + dist/pandoc.wasm. No browser. No PATH pandoc.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  EXIT,
  findWasmtime,
  locateWasmEngine,
  readDistManifest,
  repoRoot,
  runPandocWasm,
  sha256File,
  wasmtimeVersionLine,
} from '../packages/conversion-contract/index.mjs';

function parseArgs(argv) {
  let engine = 'wasm';
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg.startsWith('--engine=')) engine = arg.slice(9);
    else if (arg === '--engine') engine = argv[++i];
    else {
      const err = new Error(`未知参数: ${arg}`);
      err.exitCode = EXIT.USAGE;
      throw err;
    }
  }
  if (engine !== 'wasm' && engine !== 'native') {
    const err = new Error(`未知引擎: ${engine}`);
    err.exitCode = EXIT.USAGE;
    throw err;
  }
  return { engine, help };
}

function runCapture(wasmtime, wasmPath, workDir, guestArgs) {
  return runPandocWasm({
    wasmPath,
    wasmtime,
    guestArgs,
    workDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(err.exitCode || EXIT.USAGE);
  }
  if (opts.help) {
    process.stdout.write('node scripts/runtime-probe.mjs --engine=wasm\n');
    process.exit(EXIT.OK);
  }

  const root = repoRoot();
  const located = locateWasmEngine({ root });
  const manifest = located.manifest || readDistManifest(root);
  const wasmtime = findWasmtime();
  const wasmExists = fs.existsSync(located.wasmPath);
  const actualSha = wasmExists ? sha256File(located.wasmPath) : null;

  const report = {
    engine: opts.engine,
    wasmtime: wasmtime || null,
    wasmtimeVersion: wasmtime ? wasmtimeVersionLine(wasmtime) : null,
    wasmPath: located.wasmPath,
    wasmExists,
    wasmSha256: actualSha,
    manifestStatus: manifest ? manifest.status || null : null,
    manifestSha256: manifest && manifest.sha256 ? manifest.sha256 : null,
    extensions: manifest && manifest.extensions ? manifest.extensions : [],
    searchedPathForPandoc: false,
    browser: false,
    probes: {},
    compatible: false,
  };

  if (opts.engine === 'native') {
    report.message = 'native 探测不是 WASM 门禁；不把 PATH pandoc 标为可用。';
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exit(EXIT.ENGINE);
  }

  const problems = [];
  if (!wasmtime) problems.push('wasmtime 48.0.1 missing');
  if (!wasmExists) problems.push('pandoc.wasm missing');
  if (!manifest || !manifest.sha256) problems.push('manifest sha256 missing');
  if (actualSha && manifest && manifest.sha256 && actualSha !== manifest.sha256) {
    problems.push('sha256 mismatch');
  }

  if (problems.length === 0) {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-probe-'));
    try {
      const ver = runCapture(wasmtime, located.wasmPath, scratch, ['--version']);
      const versionText = String(ver.stdout || '');
      report.probes.version = {
        status: ver.status,
        stdout: versionText.trim().split('\n').slice(0, 3),
      };
      if (ver.status !== 0 || versionText.trim().split('\n')[0] !== `pandoc ${manifest.pandocTag}`) {
        problems.push('guest --version failed');
      }

      fs.writeFileSync(path.join(scratch, 'id.lua'), 'function Pandoc(doc)\n  io.stderr:write("LUA_OK\\n")\n  return doc\nend\n');
      fs.writeFileSync(path.join(scratch, 'in.md'), 'Hello from probe.\n');
      const lua = runCapture(wasmtime, located.wasmPath, scratch, [
        'in.md', '-t', 'json', '--lua-filter=id.lua', '-o', 'out.json',
      ]);
      report.probes.luaFilter = {
        status: lua.status,
        stderrHasLuaOk: /LUA_OK/.test(String(lua.stderr || '')),
      };
      if (lua.status !== 0 || !report.probes.luaFilter.stderrHasLuaOk) {
        problems.push('lua-filter probe failed');
      }

      fs.writeFileSync(path.join(scratch, 'bad.lua'), 'error("INTENTIONAL_LUA_FAIL")\n');
      const bad = runCapture(wasmtime, located.wasmPath, scratch, [
        'in.md', '-t', 'json', '--lua-filter=bad.lua', '-o', 'bad.json',
      ]);
      report.probes.luaError = {
        status: bad.status,
        stderrHasIntentional: /INTENTIONAL_LUA_FAIL/.test(String(bad.stderr || '')),
      };
      if (bad.status === 0 || !report.probes.luaError.stderrHasIntentional) {
        problems.push('lua error path did not fail loudly');
      }

      const ext = runCapture(wasmtime, located.wasmPath, scratch, [
        'in.md', '-f', 'docx+docx_style_data', '-t', 'json', '-o', 'no.json',
      ]);
      const extErr = String(ext.stderr || ext.stdout || '');
      report.probes.unknownExtension = {
        status: ext.status,
        refused: /docx_style_data/.test(extErr),
      };
      if (ext.status === 0) {
        problems.push('unknown extension was accepted');
      }
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  }

  report.problems = problems;
  report.compatible = problems.length === 0;
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exit(report.compatible ? EXIT.OK : EXIT.ENGINE);
}

main(process.argv.slice(2));
