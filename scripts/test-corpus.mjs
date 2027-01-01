#!/usr/bin/env node
// pandoc-plus · scripts/test-corpus.mjs
// Real-directory batch. Missing --input-dir => not-run, non-zero. Does not invent a corpus.

import fs from 'node:fs';
import path from 'node:path';
import {
  EXIT,
  emptyTestReport,
  repoRoot,
  writeStderrJson,
} from '../packages/conversion-contract/index.mjs';
import { scanCorpusDir } from '../packages/cli/corpus-scan.mjs';

function parseArgs(argv) {
  const opts = {
    inputDir: null,
    engine: 'wasm',
    outputs: 'html,epub',
    profile: 'academic',
    reportDir: null,
    resume: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const take = (name) => {
      if (arg.includes('=')) return arg.slice(arg.indexOf('=') + 1);
      const v = argv[i + 1];
      if (v == null || v.startsWith('-')) {
        const err = new Error(`${name} 缺少值`);
        err.exitCode = EXIT.USAGE;
        throw err;
      }
      i += 1;
      return v;
    };
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--resume') opts.resume = true;
    else if (arg === '--input-dir' || arg.startsWith('--input-dir=')) opts.inputDir = take('--input-dir');
    else if (arg === '--engine' || arg.startsWith('--engine=')) opts.engine = take('--engine');
    else if (arg === '--outputs' || arg.startsWith('--outputs=')) opts.outputs = take('--outputs');
    else if (arg === '--profile' || arg.startsWith('--profile=')) opts.profile = take('--profile');
    else if (arg === '--report-dir' || arg.startsWith('--report-dir=')) opts.reportDir = take('--report-dir');
    else {
      const err = new Error(`未知参数: ${arg}`);
      err.exitCode = EXIT.USAGE;
      throw err;
    }
  }
  return opts;
}

function writeReport(root, reportDir, report) {
  const dir = reportDir
    ? path.resolve(reportDir)
    : path.join(root, 'test-results', 'private');
  fs.mkdirSync(dir, { recursive: true });
  const outPath = path.join(dir, 'last-corpus-report.json');
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  return outPath;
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
    process.stdout.write(
      'node scripts/test-corpus.mjs --input-dir=/abs/path --engine=wasm --outputs=html,epub --profile=academic --report-dir=./test-results/private\n',
    );
    process.exit(EXIT.OK);
  }

  const root = repoRoot();

  if (!opts.inputDir) {
    const report = emptyTestReport({
      engine: opts.engine,
      planned: 0,
      extra: {
        corpus: {
          status: 'not-run',
          sourceFilesModified: null,
          reason: 'missing --input-dir; refusing to invent or scan a default corpus',
        },
      },
    });
    const outPath = writeReport(root, opts.reportDir, report);
    process.stderr.write('缺少 --input-dir。真实语料未运行（not-run），不会报告通过。\n');
    writeStderrJson({
      code: 'CORPUS_NOT_RUN',
      severity: 'error',
      stage: 'corpus',
      action: 'not-run',
      message: 'missing --input-dir',
      report: outPath,
    });
    process.exit(EXIT.BATCH);
  }

  const inputDir = path.resolve(opts.inputDir);
  if (!fs.existsSync(inputDir) || !fs.statSync(inputDir).isDirectory()) {
    const report = emptyTestReport({
      engine: opts.engine,
      planned: 0,
      extra: {
        corpus: {
          status: 'not-run',
          sourceFilesModified: null,
          reason: `input dir missing or not a directory: ${inputDir}`,
        },
      },
    });
    report.status = 'not-run';
    const outPath = writeReport(root, opts.reportDir, report);
    process.stderr.write(`语料目录不存在: ${inputDir}\n`);
    writeStderrJson({
      code: 'CORPUS_INPUT_MISSING',
      severity: 'error',
      stage: 'corpus',
      action: 'not-run',
      message: `input dir missing: ${inputDir}`,
      report: outPath,
    });
    process.exit(EXIT.INPUT);
  }

  const scan = scanCorpusDir(inputDir, { followSymlinks: false });
  const skipped = scan.records.filter((r) => r.action === 'skip');
  const report = emptyTestReport({
    engine: opts.engine,
    planned: scan.queued.length,
    extra: {
      corpus: {
        status: opts.resume ? 'resume-scan' : 'scanned',
        sourceFilesModified: false,
        inputDir,
        queued: scan.queued.length,
        skipped: skipped.length,
        skipCodes: skipped.map((s) => s.code),
        records: scan.records,
        followSymlinks: false,
        converted: false,
        reason: 'scan-only: files were classified but not converted unless a catalog handler does so',
      },
    },
  });
  report.status = 'not-run';
  const outPath = writeReport(root, opts.reportDir, report);
  process.stderr.write(
    `语料扫描 ${inputDir}: queued=${scan.queued.length} skipped=${skipped.length}（未转换）。报告: ${outPath}\n`,
  );
  writeStderrJson({
    code: 'CORPUS_SCANNED_NOT_CONVERTED',
    severity: 'warning',
    stage: 'corpus',
    action: 'not-run',
    queued: scan.queued.length,
    skipped: skipped.length,
    report: outPath,
  });
  process.exit(EXIT.BATCH);
}

main(process.argv.slice(2));
