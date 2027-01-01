#!/usr/bin/env node
// pandoc-plus · scripts/compare-engines.mjs
// Refuse to claim wasm/native equivalence when either engine is missing.

import fs from 'node:fs';
import {
  EXIT,
  defaultWasmPath,
  findWasmtime,
  repoRoot,
  writeStderrJson,
} from '../packages/conversion-contract/index.mjs';

function parseArgs(argv) {
  let suite = 'regression';
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg.startsWith('--suite=')) suite = arg.slice(8);
    else if (arg === '--suite') suite = argv[++i];
    else {
      const err = new Error(`未知参数: ${arg}`);
      err.exitCode = EXIT.USAGE;
      throw err;
    }
  }
  return { suite, help };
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
    process.stdout.write('node scripts/compare-engines.mjs --suite=regression\n');
    process.exit(EXIT.OK);
  }

  const root = repoRoot();
  const wasmPath = defaultWasmPath(root);
  const wasmtime = findWasmtime();
  const wasmExists = fs.existsSync(wasmPath);

  writeStderrJson({
    code: 'ENGINE_COMPARE_NOT_RUN',
    severity: 'error',
    stage: 'compare',
    action: 'not-run',
    message: '无法对照原生与 WASM：M0 两侧引擎均未就绪。不会用 PATH pandoc 冒充 wasm 结果。',
    suite: opts.suite,
    wasmExists,
    wasmtime: wasmtime || null,
    nativeHandshake: false,
    equivalent: null,
  });
  process.exit(EXIT.ENGINE);
}

main(process.argv.slice(2));
