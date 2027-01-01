#!/usr/bin/env node
// pandoc-plus · scripts/test.mjs
// Local WASM runner: execute whatever can be asserted; never mark passed without assertions.

import fs from 'node:fs';
import path from 'node:path';
import {
  EXIT,
  EXTENSION_NAME,
  FILTER_ENTRY,
  PROTOCOL_VERSION,
  REPORT_SCHEMA,
  findWasmtime,
  locateWasmEngine,
  readDistManifest,
  repoRoot,
  sha256File,
  wasmtimeVersionLine,
} from '../packages/conversion-contract/index.mjs';
import { AssertionError, NotRunError } from './lib/test-assert.mjs';
import { caseInSuite, runCase } from '../tests/wasm/cases.mjs';
import { listFilesRecursive, sha256Files } from '../tests/wasm/run-job.mjs';

const KNOWN_SUITES = new Set([
  'all',
  'upstream',
  'regression',
  'wasm',
  'unit',
  'epub',
  'security',
  'performance',
]);

const VISUAL_REASON = 'This test plan does not run a browser or reading-system renderer.';

function parseArgs(argv) {
  let engine = 'wasm';
  let suite = 'all';
  let help = false;
  let allowNotRun = false;
  const ids = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }
    if (arg === '--allow-not-run') {
      allowNotRun = true;
      continue;
    }
    if (arg.startsWith('--engine=')) {
      engine = arg.slice(9);
      continue;
    }
    if (arg === '--engine') {
      engine = argv[++i];
      continue;
    }
    if (arg.startsWith('--suite=')) {
      suite = arg.slice(8);
      continue;
    }
    if (arg === '--suite') {
      suite = argv[++i];
      continue;
    }
    if (arg.startsWith('--id=')) {
      ids.push(...arg.slice(5).split(',').map((s) => s.trim()).filter(Boolean));
      continue;
    }
    if (arg === '--id') {
      ids.push(...String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean));
      continue;
    }
    const err = new Error(`未知参数: ${arg}`);
    err.exitCode = EXIT.USAGE;
    throw err;
  }
  if (engine !== 'wasm' && engine !== 'native') {
    const err = new Error(`未知引擎: ${engine}`);
    err.exitCode = EXIT.USAGE;
    throw err;
  }
  if (!KNOWN_SUITES.has(suite)) {
    const err = new Error(`未知套件: ${suite}`);
    err.exitCode = EXIT.USAGE;
    throw err;
  }
  return { engine, suite, help, allowNotRun, ids };
}

function hashTree(root, relDir) {
  const dir = path.join(root, relDir);
  if (!fs.existsSync(dir)) return null;
  const files = listFilesRecursive(dir).filter((f) => fs.statSync(f).isFile());
  if (files.length === 0) return null;
  return sha256Files(files, root);
}

function countBy(cases, status) {
  return cases.filter((c) => c.status === status).length;
}

function overallStatus(summary) {
  if (summary.failed > 0) return 'failed';
  if (summary.notRun > 0) return 'not-run';
  if (summary.passed > 0 && summary.notRun === 0 && summary.failed === 0) return 'passed';
  if (summary.skipped === summary.planned && summary.planned > 0) return 'skipped';
  return 'not-run';
}

async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(err.exitCode || EXIT.USAGE);
  }
  if (opts.help) {
    process.stdout.write(
      'node scripts/test.mjs --engine=wasm --suite=all [--allow-not-run]\n',
    );
    process.exit(EXIT.OK);
  }

  const root = repoRoot();
  const catalogPath = path.join(root, 'tests', 'catalog.json');
  if (!fs.existsSync(catalogPath)) {
    process.stderr.write(`找不到 ${catalogPath}\n`);
    process.exit(EXIT.USAGE);
  }

  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const allCases = Array.isArray(catalog.cases) ? catalog.cases : [];
  const selected = allCases.filter((c) => {
    if (opts.ids && opts.ids.length && !opts.ids.includes(c.id)) return false;
    return caseInSuite(c.id, opts.suite);
  });
  const planned = selected.length;

  const located = locateWasmEngine({ root });
  const manifest = located.manifest || readDistManifest(root);
  const wasmExists = Boolean(located.wasmPath && fs.existsSync(located.wasmPath));
  const wasmSha = wasmExists ? sha256File(located.wasmPath) : null;
  const wasmtime = findWasmtime();
  const runtimeVersion = wasmtime ? wasmtimeVersionLine(wasmtime) : null;
  const extensions = (manifest && (manifest.extensions || manifest.capabilities)) || [];
  const hasDocxStyleData = extensions.includes(EXTENSION_NAME);

  const ctx = {
    root,
    engineKind: opts.engine,
    wasmPath: located.wasmPath,
    wasmExists,
    wasmSha,
    manifest,
    wasmtime,
    wasmtimeVersion: runtimeVersion,
    hasDocxStyleData,
    spawned: [],
    probe: null,
    baseAst: null,
    caseResults: [],
    visualRenderingPolicy: 'not-evaluated',
  };

  const caseReports = [];
  for (const c of selected) {
    let row;
    try {
      const result = await runCase(ctx, c);
      const status = result.status;
      if (status === 'passed') {
        const asserts = result.assertions || [];
        if (asserts.length === 0 || asserts.some((a) => a.passed === false)) {
          row = {
            id: c.id,
            title: c.title || null,
            layer: c.layer || null,
            priority: c.priority || null,
            status: 'failed',
            visualRendering: 'not-evaluated',
            reason: 'internal: passed without executed assertions',
            assertions: asserts,
            evidence: result.evidence || null,
          };
        } else {
          row = {
            id: c.id,
            title: c.title || null,
            layer: c.layer || null,
            priority: c.priority || null,
            status: 'passed',
            visualRendering: 'not-evaluated',
            assertions: asserts,
            evidence: result.evidence || null,
          };
        }
      } else {
        row = {
          id: c.id,
          title: c.title || null,
          layer: c.layer || null,
          priority: c.priority || null,
          status,
          visualRendering: 'not-evaluated',
          reason: result.reason || null,
          assertions: result.assertions || [],
          evidence: result.evidence || null,
        };
      }
    } catch (err) {
      if (err instanceof NotRunError) {
        row = {
          id: c.id,
          title: c.title || null,
          layer: c.layer || null,
          priority: c.priority || null,
          status: 'not-run',
          visualRendering: 'not-evaluated',
          reason: err.reason,
          message: err.message,
        };
      } else if (err instanceof AssertionError) {
        row = {
          id: c.id,
          title: c.title || null,
          layer: c.layer || null,
          priority: c.priority || null,
          status: 'failed',
          visualRendering: 'not-evaluated',
          reason: err.message,
          assertions: [{
            path: err.path || '$',
            passed: false,
            message: err.message,
            expected: err.expected,
            actual: err.actual,
          }],
        };
      } else {
        row = {
          id: c.id,
          title: c.title || null,
          layer: c.layer || null,
          priority: c.priority || null,
          status: 'failed',
          visualRendering: 'not-evaluated',
          reason: err && err.stack ? err.stack : String(err),
        };
      }
    }
    caseReports.push(row);
    ctx.caseResults = caseReports;
    const n = caseReports.length;
    process.stderr.write(
      `[${n}/${planned}] ${row.status} ${c.id}${row.reason ? ` (${row.reason})` : ''}\n`,
    );
  }

  const summary = {
    planned,
    passed: countBy(caseReports, 'passed'),
    failed: countBy(caseReports, 'failed'),
    skipped: countBy(caseReports, 'skipped'),
    notRun: countBy(caseReports, 'not-run'),
    notEvaluated: countBy(caseReports, 'not-evaluated'),
  };
  const executed = summary.passed + summary.failed;

  const lockPath = path.join(root, 'build-lock.json');
  let upstreamCommit = (manifest && manifest.pandocCommit) || null;
  if (!upstreamCommit && fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    upstreamCommit = lock.pandoc && lock.pandoc.commit ? lock.pandoc.commit : null;
  }

  const report = {
    reportSchema: REPORT_SCHEMA,
    status: overallStatus(summary),
    engine: {
      kind: opts.engine,
      sha256: wasmSha,
      runtime: wasmtime || null,
      runtimeVersion: runtimeVersion || null,
    },
    pipeline: {
      upstreamCommit,
      patchSeriesHash: fs.existsSync(path.join(root, 'patches', 'series'))
        ? sha256File(path.join(root, 'patches', 'series'))
        : null,
      sourceSchema: PROTOCOL_VERSION,
      filterHash: hashTree(root, path.dirname(FILTER_ENTRY)),
      profileHash: hashTree(root, 'profiles'),
    },
    summary,
    corpus: {
      status: 'not-run',
      sourceFilesModified: null,
      reason: 'this harness does not scan a user --input-dir; see scripts/test-corpus.mjs',
    },
    visualRendering: {
      status: 'not-evaluated',
      reason: VISUAL_REASON,
    },
    catalog: {
      path: catalogPath,
      schema: catalog.schema || null,
      document_version: catalog.document_version || null,
      cases_count: catalog.cases_count || allCases.length,
    },
    suite: opts.suite,
    allowNotRun: opts.allowNotRun,
    executed,
    cases: caseReports,
    note: 'not-run is not a pass. visualRendering is not-evaluated. Failures are never hidden by --allow-not-run.',
  };

  if (report.summary.passed > 0) {
    const bogus = caseReports.filter((c) => c.status === 'passed' && !(c.assertions && c.assertions.length));
    if (bogus.length) {
      report.status = 'failed';
      report.summary.failed += bogus.length;
      report.summary.passed -= bogus.length;
    }
  }

  const outDir = path.join(root, 'test-results');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'last-report.json');
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(report, null, 2)}\n`);
  fs.renameSync(tmpPath, outPath);

  process.stdout.write(`wrote ${outPath}\n`);
  process.stdout.write(
    `engine=${report.engine.kind} sha256=${report.engine.sha256 || 'null'} runtime=${report.engine.runtimeVersion || 'null'}\n`,
  );
  process.stdout.write(
    `status=${report.status} planned=${summary.planned} executed=${executed} `
      + `passed=${summary.passed} failed=${summary.failed} skipped=${summary.skipped} `
      + `not-run=${summary.notRun} not-evaluated=${summary.notEvaluated} `
      + `visualRendering=${report.visualRendering.status}\n`,
  );

  const failedRows = caseReports.filter((c) => c.status === 'failed');
  for (const f of failedRows) {
    const first = (f.assertions || []).find((a) => a.passed === false);
    const loc = first && first.path ? first.path : '$';
    process.stderr.write(`FAIL ${f.id} at ${loc}: ${f.reason || (first && first.message) || 'assertion failed'}\n`);
  }

  if (summary.failed > 0) {
    process.stderr.write(`失败 ${summary.failed} 条；退出 ${EXIT.BATCH}。\n`);
    process.exit(EXIT.BATCH);
  }
  if (summary.notRun > 0 && !opts.allowNotRun) {
    process.stderr.write(
      `已执行 ${executed} 条，仍有 ${summary.notRun} 条 not-run；退出 ${EXIT.BATCH}（可用 --allow-not-run 在无失败时放行）。\n`,
    );
    process.exit(EXIT.BATCH);
  }
  process.exit(EXIT.OK);
}

main(process.argv.slice(2)).catch((err) => {
  process.stderr.write(`${err && err.stack ? err.stack : err}\n`);
  process.exit(EXIT.BATCH);
});
