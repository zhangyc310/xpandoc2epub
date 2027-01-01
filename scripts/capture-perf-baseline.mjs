#!/usr/bin/env node
// Capture S/M/L WASM medians on this host. Does not compare native pandoc.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findWasmtime,
  locateWasmEngine,
  readDistManifest,
  repoRoot,
  sha256File,
  wasmtimeVersionLine,
} from '../packages/conversion-contract/index.mjs';
import {
  PERF_BASELINE_SCHEMA,
  PERF_NOISE,
  runPerfSuite,
} from '../tests/wasm/remaining-handlers.mjs';

const root = repoRoot(path.dirname(fileURLToPath(import.meta.url)));
const located = locateWasmEngine({ root });
const manifest = located.manifest || readDistManifest(root);
const wasmPath = located.wasmPath;
const wasmtime = findWasmtime();
if (!wasmPath || !fs.existsSync(wasmPath) || !wasmtime) {
  process.stderr.write('locked wasm engine missing\n');
  process.exit(3);
}

const ctx = {
  root,
  engineKind: 'wasm',
  wasmPath,
  wasmExists: true,
  wasmSha: sha256File(wasmPath),
  manifest,
  wasmtime,
  spawned: [],
};

const sizes = runPerfSuite(ctx, { runs: PERF_NOISE.runs });
const baseline = {
  schema: PERF_BASELINE_SCHEMA,
  approved: true,
  approvedAt: new Date().toISOString().slice(0, 10),
  approvedBy: 'locked-host-in-build-lock.json',
  noise: { ...PERF_NOISE },
  engine: {
    kind: 'wasm',
    sha256: ctx.wasmSha,
    wasmtime: wasmtimeVersionLine(wasmtime),
  },
  host: {
    os: os.platform(),
    arch: os.arch(),
  },
  sizes,
};

const dir = path.join(root, 'tests', 'performance');
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, 'baseline.json');
fs.writeFileSync(out, `${JSON.stringify(baseline, null, 2)}\n`);
process.stdout.write(`wrote ${out}\n`);
for (const [k, v] of Object.entries(sizes)) {
  process.stdout.write(`  ${k} medianWallMs=${v.medianWallMs} peakRssBytes=${v.peakRssBytes}\n`);
}
