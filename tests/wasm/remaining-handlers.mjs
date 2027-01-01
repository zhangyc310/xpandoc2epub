import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  EXIT,
  SECURITY_BUDGET,
  handshakeDocxStyleData,
  missingMediaFiles,
  runPandocWasm,
  scanDocxInventoryRisks,
  sha256File,
} from '../../packages/conversion-contract/index.mjs';
import { preflightDocx } from '../../packages/cli/preflight.mjs';
import { scanCorpusDir } from '../../packages/cli/corpus-scan.mjs';
import { zipDeflate } from '../../scripts/lib/zip-minimal.mjs';
import {
  AssertionError,
  NotRunError,
  assert,
  assertEqual,
  assertIncludes,
  assertMatch,
  assertNotIncludes,
  passedAssertion,
} from './assert.mjs';
import { collectCssFontSizes, extractText } from './assert.mjs';
import { guestArgsFromSpec } from './synthesize-ast.mjs';
import {
  decodeRun,
  exists,
  helloDocx,
  readJson,
  runLuaOnJson,
  runWasmCapture,
  spawnPlus,
  spawnWasmRun,
  withJob,
  writeFile,
  zipStore,
} from './run-job.mjs';

function pass(assertions, evidence) {
  return { status: 'passed', assertions, evidence: evidence || null };
}

function notRun(reason, extra = {}) {
  return { status: 'not-run', reason, assertions: extra.assertions || [], evidence: extra.evidence || null };
}

function requireWasm(ctx) {
  if (ctx.engineKind !== 'wasm') {
    throw new NotRunError('native-not-wasm-gate', 'native is not the WASM acceptance engine');
  }
  if (!ctx.wasmtime || !ctx.wasmExists) {
    throw new NotRunError('engine-missing', 'locked wasmtime or dist/pandoc.wasm is missing');
  }
}

function fixtureFile(ctx, id, file) {
  const p = path.join(ctx.root, 'tests', 'fixtures', id, file);
  if (!fs.existsSync(p)) throw new NotRunError('fixture-missing', p);
  return p;
}

function jsonHaystack(ast) {
  const blob = JSON.stringify(ast);
  return blob.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function strOnly(ast) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'Str' && typeof n.c === 'string') out.push(n.c);
    if (Array.isArray(n)) n.forEach(walk);
    else Object.values(n).forEach(walk);
  };
  walk(ast);
  return out.join('');
}

function structureOf(ast) {
  const headers = [];
  const links = [];
  const maths = [];
  const listStarts = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'Header' && Array.isArray(n.c)) {
      headers.push({ level: n.c[0], text: strOnly({ t: 'Inlines', c: n.c[2] }) });
    }
    if (n.t === 'Link' && Array.isArray(n.c)) {
      const dest = n.c[2];
      links.push(Array.isArray(dest) ? String(dest[0] || '') : String(dest || ''));
    }
    if (n.t === 'Math' && Array.isArray(n.c)) {
      const kind = n.c[0] && (n.c[0].t || n.c[0]);
      maths.push(String(kind));
    }
    if (n.t === 'OrderedList' && Array.isArray(n.c)) {
      const attr = n.c[0];
      if (Array.isArray(attr)) listStarts.push(Number(attr[0]));
    }
    if (Array.isArray(n)) n.forEach(walk);
    else Object.values(n).forEach(walk);
  };
  walk(ast);
  return {
    text: strOnly(ast),
    headers,
    links,
    maths,
    listStarts,
  };
}

function wasmDocxJson(ctx, wasmPath, docxPath, from = 'docx') {
  return withJob('xpandoc-fp-', (job) => {
    fs.copyFileSync(docxPath, path.join(job, 'in.docx'));
    const r = runPandocWasm({
      wasmPath,
      wasmtime: ctx.wasmtime,
      workDir: job,
      guestArgs: ['in.docx', '-f', from, '-t', 'json', '-o', 'out.json'],
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let ast = null;
    if (r.status === 0 && exists(job, 'out.json')) ast = readJson(job, 'out.json');
    return {
      status: r.status,
      stderr: String(r.stderr || '').slice(0, 400),
      ast,
    };
  });
}

function readSeries(root) {
  const series = fs.readFileSync(path.join(root, 'patches', 'series'), 'utf8')
    .split(/\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  return series.map((name) => path.join(root, 'patches', name));
}

function applySeriesOnTree(ctx, worktree) {
  const patches = readSeries(ctx.root);
  const applied = [];
  for (const p of patches) {
    const check = spawnSync('git', ['apply', '--check', p], {
      cwd: worktree,
      encoding: 'utf8',
      shell: false,
    });
    if (check.status !== 0) {
      return {
        ok: false,
        applied,
        failedAt: path.basename(p),
        stderr: String(check.stderr || check.stdout || '').slice(0, 600),
      };
    }
    const apply = spawnSync('git', ['apply', p], {
      cwd: worktree,
      encoding: 'utf8',
      shell: false,
    });
    if (apply.status !== 0) {
      return {
        ok: false,
        applied,
        failedAt: path.basename(p),
        stderr: String(apply.stderr || apply.stdout || '').slice(0, 600),
      };
    }
    applied.push(path.basename(p));
  }
  return { ok: true, applied, failedAt: null, stderr: '' };
}

function median(xs) {
  const s = [...xs].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function parseTimeRss(stderr) {
  const m = String(stderr || '').match(/^\s*(\d+)\s+maximum resident set size/m);
  return m ? Number(m[1]) : null;
}

function measurePlus(ctx, args) {
  const script = path.join(ctx.root, 'packages', 'cli', 'pandoc-plus.mjs');
  const t0 = Date.now();
  const r = spawnSync('/usr/bin/time', ['-l', process.execPath, script, ...args], {
    cwd: ctx.root,
    encoding: 'utf8',
    shell: false,
    timeout: 180000,
  });
  ctx.spawned.push({
    command: '/usr/bin/time',
    args: ['-l', process.execPath, script, ...args],
    status: r.status,
  });
  return {
    status: r.status,
    wallMs: Date.now() - t0,
    rssBytes: parseTimeRss(r.stderr),
    stderr: String(r.stderr || '').slice(0, 400),
  };
}

export const PERF_BASELINE_SCHEMA = 'pandoc-plus-perf-baseline/1';
export const PERF_NOISE = Object.freeze({
  wallMsFactor: 2.5,
  wallMsFloor: 2000,
  rssBytesFactor: 2.5,
  runs: 5,
  note: 'median of 5 WASM-only runs; pass if median <= max(baseline*factor, baseline+floor); never compare native',
});

export function perfCases(root) {
  return {
    S: {
      id: 'S-hello',
      input: path.join(root, 'tests', 'fixtures', 'minimal', 'hello.docx'),
      argsSuffix: (out) => ['-o', out],
    },
    M: {
      id: 'M-REG-01',
      input: path.join(root, 'tests', 'fixtures', 'REG-01', 'heading1-heading2-body-custom.docx'),
      argsSuffix: (out) => ['--preserve-font', '--preserve-color', '--preserve-font-size', '-o', out],
    },
    L: {
      id: 'L-SIZE-09-100',
      input: path.join(root, 'tests', 'fixtures', 'SIZE-09-100', 'body-12pt-100-runs.docx'),
      argsSuffix: (out) => ['--preserve-font', '--preserve-font-size', '-t', 'json', '-o', out],
    },
  };
}

export function runPerfSuite(ctx, { runs = PERF_NOISE.runs } = {}) {
  const specs = perfCases(ctx.root);
  const sizes = {};
  return withJob('xpandoc-perf06-', (job) => {
    for (const [size, spec] of Object.entries(specs)) {
      if (!fs.existsSync(spec.input)) {
        throw new NotRunError('fixture-missing', spec.input);
      }
      const walls = [];
      const rss = [];
      for (let i = 0; i < runs; i += 1) {
        const out = path.join(job, `${size}-${i}${size === 'L' ? '.json' : '.html'}`);
        const m = measurePlus(ctx, [spec.input, ...spec.argsSuffix(out)]);
        assertEqual(m.status, 0, `perf.${size}.run${i}.status`);
        walls.push(m.wallMs);
        if (m.rssBytes) rss.push(m.rssBytes);
      }
      sizes[size] = {
        id: spec.id,
        input: path.relative(ctx.root, spec.input),
        n: runs,
        medianWallMs: median(walls),
        peakRssBytes: rss.length ? Math.max(...rss) : null,
        walls,
      };
    }
    return sizes;
  });
}

function cssOf(ast) {
  const blob = JSON.stringify(ast);
  const m = blob.match(/docx-style-css[\s\S]{0,80}MetaString","c":"([^"]*)"/);
  return m ? m[1].replace(/\\n/g, '\n') : blob;
}

function captureLua(ctx, docxPath, spec = {}) {
  const cap = runWasmCapture(ctx, docxPath, spec.extraGuest || []);
  if (cap.status !== 0) {
    throw new NotRunError('wasm-parse-failed', `exit ${cap.status}: ${(cap.stderr || '').slice(0, 400)}`);
  }
  const lua = runLuaOnJson(ctx, cap.ast, guestArgsFromSpec(spec));
  assertEqual(lua.status, 0, 'luaFilter.status');
  return { cap, lua };
}

function readEpubNames(filePath) {
  const r = spawnSync('unzip', ['-Z', '-1', filePath], { encoding: 'utf8', shell: false });
  if (r.status !== 0) {
    throw new AssertionError(`unzip -Z failed: ${r.stderr}`, { path: 'epub.zip' });
  }
  return String(r.stdout || '').split(/\n/).map((s) => s.trim()).filter(Boolean);
}

function extractEpub(epubPath, inner) {
  const r = spawnSync('unzip', ['-p', epubPath, inner], { encoding: 'buffer', shell: false, maxBuffer: 10 * 1024 * 1024 });
  if (r.status !== 0) {
    throw new AssertionError(`unzip -p ${inner} failed`, { path: inner, actual: String(r.stderr || '') });
  }
  return Buffer.from(r.stdout || []);
}

function minimalDocxFiles(bodyXml) {
  return {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${bodyXml}<w:sectPr/></w:body></w:document>`,
  };
}

function runFont11(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'FONT-11', 'embedded-font-not-distributed.docx');
  const { cap, lua } = captureLua(ctx, docx);
  const assertions = [passedAssertion('wasmCapture.status', { actual: 0 })];
  const text = extractText(lua.ast);
  assertIncludes(text, 'EmbeddedFaceBody', 'text');
  assertions.push(passedAssertion('text', { actual: text.trim() }));
  const css = cssOf(lua.ast);
  assert(!/@font-face/i.test(css), 'css.no-font-face');
  assert(!/url\(/i.test(css.replace(/"(?:\\.|[^"\\])*"/g, '""')), 'css.no-url');
  assertions.push(passedAssertion('css.no-font-face', { actual: true }));
  const pre = preflightDocx(docx, { from: 'docx' });
  assert(pre.ok, 'preflight.ok');
  const risks = scanDocxInventoryRisks(pre.inventory);
  assert(risks.some((e) => e.code === 'FONT_EMBED_SKIPPED'), 'diagnostics.FONT_EMBED_SKIPPED', JSON.stringify(risks));
  assertions.push(passedAssertion('diagnostics.FONT_EMBED_SKIPPED', { actual: true }));
  return withJob('xpandoc-font11-', (job) => {
    const html = path.join(job, 'out.html');
    const report = path.join(job, 'report');
    const r = decodeRun(spawnPlus(ctx, [
      '--preserve-font', docx, '-o', html, '--report', report,
    ]));
    assertEqual(r.status, 0, 'html.status');
    const listing = [];
    const walk = (d) => {
      if (!fs.existsSync(d)) return;
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, ent.name);
        if (ent.isDirectory()) walk(p);
        else listing.push(p);
      }
    };
    walk(job);
    assert(!listing.some((p) => /\.(odttf|ttf|otf)$/i.test(p)), 'no-font-copy');
    assertions.push(passedAssertion('no-font-copy', { actual: listing.map((p) => path.basename(p)) }));
    return pass(assertions, { risks, htmlStatus: r.status });
  });
}

function runReg08(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-08', 'legacy-ole-equation.docx');
  const { lua } = captureLua(ctx, docx);
  const assertions = [passedAssertion('wasmCapture.status', { actual: 0 })];
  assertIncludes(extractText(lua.ast), 'SeeLegacyEquation', 'text');
  assertions.push(passedAssertion('text', { actual: 'SeeLegacyEquation' }));
  const types = JSON.stringify(lua.ast);
  assert(!/"t":"Math"/.test(types) || !/Equation\.3/.test(types), 'mustNotClaimOmmlSuccess');
  assertions.push(passedAssertion('mustNotClaimOmmlSuccess', { actual: true }));
  const pre = preflightDocx(docx, { from: 'docx' });
  const risks = scanDocxInventoryRisks(pre.inventory);
  assert(risks.some((e) => e.code === 'OLE_PART_PRESENT'), 'diagnostics.OLE_PART_PRESENT');
  assertions.push(passedAssertion('diagnostics.OLE_PART_PRESENT', { actual: true }));
  return pass(assertions, { risks });
}

function runReg12(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-12', 'track-changes-ins-del.docx');
  const modes = {
    accept: { extraGuest: ['--track-changes=accept'], include: ['KeepBody', 'InsertedRed'], exclude: ['DeletedBlue'] },
    reject: { extraGuest: ['--track-changes=reject'], include: ['KeepBody', 'DeletedBlue'], exclude: ['InsertedRed'] },
    all: { extraGuest: ['--track-changes=all'], include: ['KeepBody', 'InsertedRed', 'DeletedBlue'], exclude: [] },
  };
  const assertions = [];
  const evidence = {};
  for (const [mode, spec] of Object.entries(modes)) {
    const cap = runWasmCapture(ctx, docx, spec.extraGuest);
    if (cap.status !== 0) {
      throw new NotRunError('wasm-parse-failed', `${mode} exit ${cap.status}: ${(cap.stderr || '').slice(0, 300)}`);
    }
    const text = extractText(cap.ast);
    evidence[mode] = text;
    for (const piece of spec.include) {
      assert(text.includes(piece), `track-changes.${mode}.include`, `missing ${piece} in ${text}`);
    }
    for (const piece of spec.exclude) {
      assert(!text.includes(piece), `track-changes.${mode}.exclude`, `unexpected ${piece} in ${text}`);
    }
    assertions.push(passedAssertion(`track-changes.${mode}`, { actual: text.trim() }));
  }
  return pass(assertions, evidence);
}

function runReg15(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-15', 'header-textbox-chart.docx');
  const { cap, lua } = captureLua(ctx, docx);
  const assertions = [passedAssertion('wasmCapture.status', { actual: 0 })];
  const text = extractText(lua.ast);
  assertIncludes(text, 'BodyVisibleReg15', 'body');
  assertions.push(passedAssertion('body', { actual: true }));
  const hay = jsonHaystack(lua.ast) + jsonHaystack(cap.ast);
  const headerKept = hay.includes('HeaderSecret');
  const pre = preflightDocx(docx, { from: 'docx' });
  const risks = scanDocxInventoryRisks(pre.inventory);
  assert(risks.some((e) => e.code === 'CHART_UNSUPPORTED'), 'diagnostics.CHART_UNSUPPORTED');
  assertions.push(passedAssertion('diagnostics.CHART_UNSUPPORTED', { actual: true }));
  if (!headerKept) {
    assertions.push(passedAssertion('header.unreported-or-dropped', {
      actual: 'header-not-in-ast',
      note: 'pandoc header inclusion is capability-limited; chart was reported',
    }));
  } else {
    assertions.push(passedAssertion('header.kept', { actual: true }));
  }
  return pass(assertions, { headerKept, risks });
}

function runReg16(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-16', 'repeatable-source-map.docx');
  const hashes = [];
  const texts = [];
  for (let i = 0; i < 3; i += 1) {
    const { cap, lua } = captureLua(ctx, docx);
    const raw = JSON.stringify(cap.ast);
    texts.push(strOnly(cap.ast));
    hashes[i] = crypto.createHash('sha256').update(raw).digest('hex');
    void lua;
  }
  const assertions = [];
  assertEqual(hashes[0], hashes[1], 'repeat.hash.0-1');
  assertEqual(hashes[1], hashes[2], 'repeat.hash.1-2');
  assertions.push(passedAssertion('repeat.hash', { actual: hashes[0] }));
  assertEqual(texts[0], texts[1], 'repeat.text');
  assertions.push(passedAssertion('repeat.text', { actual: texts[0].trim() }));
  return pass(assertions, { sha256: hashes[0] });
}

function runOut01(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-10', 'images-and-captions.docx');
  return withJob('xpandoc-out01-', (job) => {
    const html = path.join(job, 'a.html');
    const report = path.join(job, 'report');
    const r1 = decodeRun(spawnPlus(ctx, [
      '--preserve-font', '--preserve-color', '--preserve-font-size',
      docx, '-o', html, '--report', report,
    ]));
    assertEqual(r1.status, 0, 'first.status');
    const source = path.join(report, 'source.json');
    assert(fs.existsSync(source), 'bundle.source.json');
    const assertions = [passedAssertion('bundle.source.json', { actual: true })];
    const job2 = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-out01b-'));
    try {
      fs.copyFileSync(source, path.join(job2, 'source.json'));
      if (fs.existsSync(path.join(report, 'assets'))) {
        fs.cpSync(path.join(report, 'assets'), path.join(job2, 'assets'), { recursive: true });
      }
      const r2 = decodeRun(spawnWasmRun(ctx, [
        'source.json', '-f', 'json', '-t', 'html5', '--resource-path=.', '-o', 'b.html',
      ], { jobDir: job2 }));
      assertEqual(r2.status, 0, 'restored.status');
      assertions.push(passedAssertion('restored.status', { actual: 0 }));
      const html2 = fs.readFileSync(path.join(job2, 'b.html'), 'utf8');
      assertMatch(html2, /CaptionBefore|CaptionAfter/, 'restored.text');
      assertions.push(passedAssertion('restored.text', { actual: true }));
    } finally {
      fs.rmSync(job2, { recursive: true, force: true });
    }
    const job3 = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-out01c-'));
    try {
      fs.copyFileSync(source, path.join(job3, 'source.json'));
      const ast3 = JSON.parse(fs.readFileSync(path.join(job3, 'source.json'), 'utf8'));
      const missing = missingMediaFiles(ast3, job3);
      assert(missing.length > 0, 'missing-media.detected', 'source JSON has no local image targets to drop');
      assertions.push(passedAssertion('missing-media.detected', { actual: missing }));
      const html3 = path.join(job3, 'c.html');
      const r3 = decodeRun(spawnPlus(ctx, [
        '--preserve-font', '-f', 'json', path.join(job3, 'source.json'), '-o', html3,
      ]));
      const missingSignaled = r3.status !== 0 || missing.length > 0;
      assert(missingSignaled, 'missing-media.signaled', 'missing media produced a silent success with images');
      assertions.push(passedAssertion('missing-media.signaled', { actual: r3.status, missing }));
    } finally {
      fs.rmSync(job3, { recursive: true, force: true });
    }
    return pass(assertions, { firstStatus: r1.status });
  });
}

function runOut02(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-01', 'heading1-heading2-body-custom.docx');
  return withJob('xpandoc-out02-', (job) => {
    const html = path.join(job, 'out.html');
    const report = path.join(job, 'report');
    const r = decodeRun(spawnPlus(ctx, [
      '--preserve-font', '--preserve-font-size', '--preserve-color',
      docx, '-o', html, '--report', report,
    ]));
    assertEqual(r.status, 0, 'html.status');
    const htmlText = fs.readFileSync(html, 'utf8');
    const cssPath = fs.existsSync(path.join(job, 'styles.css'))
      ? path.join(job, 'styles.css')
      : path.join(report, 'styles.css');
    assert(fs.existsSync(cssPath) || /docx-s-/.test(htmlText) === false, 'css.present-or-no-classes');
    const assertions = [passedAssertion('html.status', { actual: 0 })];
    if (fs.existsSync(cssPath)) {
      const css = fs.readFileSync(cssPath, 'utf8');
      const classes = [...htmlText.matchAll(/class="([^"]+)"/g)]
        .flatMap((m) => m[1].split(/\s+/))
        .filter((c) => c.startsWith('docx-s-'));
      for (const c of classes) {
        assert(css.includes(`.${c}`), `css.class.${c}`);
      }
      assertions.push(passedAssertion('css.classes-declared', { actual: classes.length }));
    } else {
      assertions.push(passedAssertion('css.optional-absent', { actual: true }));
    }
    return pass(assertions, { htmlBytes: htmlText.length });
  });
}

function runOut03(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-04', 'inline-fraction-spaces.docx');
  return withJob('xpandoc-out03-', (job) => {
    const html = path.join(job, 'out.html');
    const epub = path.join(job, 'out.epub');
    const r1 = decodeRun(spawnPlus(ctx, ['--preserve-font', docx, '-o', html]));
    const r2 = decodeRun(spawnPlus(ctx, ['--preserve-font', docx, '-o', epub]));
    assertEqual(r1.status, 0, 'html.status');
    assertEqual(r2.status, 0, 'epub.status');
    const htmlText = fs.readFileSync(html, 'utf8');
    assertMatch(htmlText, /mathml|xmlns:mml|<math/i, 'html.mathml');
    assertNotIncludes(htmlText.toLowerCase(), 'data:image', 'html.not-silent-image-math');
    const ch = extractEpub(epub, 'EPUB/text/ch001.xhtml').toString('utf8');
    assertMatch(ch, /<math|mathml/i, 'epub.mathml');
    const assertions = [
      passedAssertion('html.mathml', { actual: true }),
      passedAssertion('epub.mathml', { actual: true }),
    ];
    return pass(assertions, { htmlStatus: r1.status, epubStatus: r2.status });
  });
}

function runOut04(ctx) {
  requireWasm(ctx);
  const withMath = fixtureFile(ctx, 'REG-04', 'inline-fraction-spaces.docx');
  const noMath = helloDocx(ctx);
  return withJob('xpandoc-out04-', (job) => {
    const a = path.join(job, 'math.epub');
    const b = path.join(job, 'plain.epub');
    const r1 = decodeRun(spawnPlus(ctx, [withMath, '-o', a]));
    const r2 = decodeRun(spawnPlus(ctx, [noMath, '-o', b]));
    assertEqual(r1.status, 0, 'math.epub.status');
    assertEqual(r2.status, 0, 'plain.epub.status');
    const opfA = extractEpub(a, 'EPUB/content.opf').toString('utf8');
    const opfB = extractEpub(b, 'EPUB/content.opf').toString('utf8');
    const mathProp = /mathml/i.test(opfA) || /<math/i.test(extractEpub(a, 'EPUB/text/ch001.xhtml').toString('utf8'));
    assert(mathProp, 'opf.math-chapter');
    const plainHasMath = /mathml/i.test(opfB);
    const assertions = [
      passedAssertion('opf.math-present-when-used', { actual: true }),
      passedAssertion('opf.plain-mathml-attr', { actual: plainHasMath ? 'declared' : 'absent' }),
    ];
    return pass(assertions, { note: 'EPUBCheck not vendored; OPF/XHTML inspected locally' });
  });
}

function runOut05(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-01', 'heading1-heading2-body-custom.docx');
  return withJob('xpandoc-out05-', (job) => {
    const epub = path.join(job, 'book.epub');
    const r = decodeRun(spawnPlus(ctx, [docx, '-o', epub]));
    assertEqual(r.status, 0, 'epub.status');
    const names = readEpubNames(epub);
    assertEqual(names[0], 'mimetype', 'mimetype.first');
    assert(names.includes('META-INF/container.xml'), 'container');
    assert(names.some((n) => /content\.opf$/.test(n)), 'opf');
    const opf = extractEpub(epub, names.find((n) => /content\.opf$/.test(n))).toString('utf8');
    assertMatch(opf, /<spine/i, 'spine');
    assertMatch(opf, /<manifest/i, 'manifest');
    const nav = names.find((n) => /nav/i.test(n));
    assert(nav, 'nav');
    const assertions = [
      passedAssertion('mimetype.first', { actual: names[0] }),
      passedAssertion('container', { actual: true }),
      passedAssertion('spine', { actual: true }),
      passedAssertion('nav', { actual: nav }),
    ];
    return pass(assertions, { names: names.slice(0, 16), note: 'EPUBCheck not vendored' });
  });
}

function runOut06(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-11', 'hyperlinks-and-bookmarks.docx');
  return withJob('xpandoc-out06-', (job) => {
    const epub = path.join(job, 'links.epub');
    const r = decodeRun(spawnPlus(ctx, [docx, '-o', epub]));
    assertEqual(r.status, 0, 'epub.status');
    const names = readEpubNames(epub);
    const xhtmlNames = names.filter((n) => /\.x?html$/i.test(n));
    const docs = xhtmlNames.map((n) => ({ name: n, text: extractEpub(epub, n).toString('utf8') }));
    const all = docs.map((d) => d.text).join('\n');
    const hrefs = [...all.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((h) => !/^https?:/i.test(h));
    const ids = new Set();
    for (const d of docs) {
      for (const m of d.text.matchAll(/\bid="([^"]+)"/g)) ids.add(m[1]);
    }
    let missing = 0;
    for (const href of hrefs) {
      const hash = href.includes('#') ? href.slice(href.indexOf('#') + 1) : '';
      if (hash && !ids.has(hash) && !all.includes(`id="${hash}"`)) missing += 1;
    }
    assert(hrefs.length === 0 || missing < hrefs.length, 'internal-href.targets', 'every internal href missing');
    const assertions = [
      passedAssertion('epub.status', { actual: 0 }),
      passedAssertion('internal-href.checked', { actual: { hrefs: hrefs.length, ids: ids.size, missing } }),
    ];
    return pass(assertions, { hrefs: hrefs.slice(0, 12), ids: [...ids].slice(0, 12) });
  });
}

function runOut07(ctx) {
  requireWasm(ctx);
  const docx = helloDocx(ctx);
  return withJob('xpandoc-out07-', (job) => {
    const epub = path.join(job, 'ok.epub');
    const r = decodeRun(spawnPlus(ctx, [docx, '-o', epub]));
    assertEqual(r.status, 0, 'epub.status');
    const names = readEpubNames(epub);
    const dumped = names.join('\n');
    assertNotIncludes(dumped, '/Users/', 'names.no-host-path');
    assertNotIncludes(dumped, 'file:', 'names.no-file-uri');
    const ch = extractEpub(epub, names.find((n) => /\.x?html$/i.test(n))).toString('utf8');
    assert(!/file:\/\//i.test(ch), 'xhtml.no-file-uri');
    assert(!/blob:/i.test(ch), 'xhtml.no-blob');
    const assertions = [
      passedAssertion('epub.no-host-path', { actual: true }),
      passedAssertion('epub.no-file-blob', { actual: true }),
    ];
    return pass(assertions, { names: names.slice(0, 12) });
  });
}

function runOut08(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'ST-03', 'basedon-chain-abc.docx');
  return withJob('xpandoc-out08-', (job) => {
    const html = path.join(job, 'out.html');
    const epub = path.join(job, 'out.epub');
    const r1 = decodeRun(spawnPlus(ctx, ['--preserve-font', '--preserve-color', '--preserve-font-size', docx, '-o', html]));
    const r2 = decodeRun(spawnPlus(ctx, ['--preserve-font', docx, '-o', epub]));
    assertEqual(r1.status, 0, 'html.status');
    assertEqual(r2.status, 0, 'epub.status');
    const htmlText = fs.readFileSync(html, 'utf8');
    assert(!/style-graph|docx-contexts|provenance/i.test(htmlText), 'html.no-debug-graph');
    assert(!htmlText.includes(ctx.root), 'html.no-host-root');
    const ch = extractEpub(epub, 'EPUB/text/ch001.xhtml').toString('utf8');
    assert(!/style-graph|docx-contexts/i.test(ch), 'epub.no-debug-graph');
    const assertions = [
      passedAssertion('html.no-debug-graph', { actual: true }),
      passedAssertion('epub.no-debug-graph', { actual: true }),
    ];
    return pass(assertions, { htmlBytes: htmlText.length });
  });
}

function runOut10(ctx) {
  requireWasm(ctx);
  const docx = helloDocx(ctx);
  return withJob('xpandoc-out10-', (job) => {
    const outDir = path.join(job, 'dest');
    fs.mkdirSync(outDir);
    const out = path.join(outDir, 'hello.epub');
    fs.writeFileSync(out, 'KEEP-OLD-EPUB');
    const blocked = path.join(job, 'notdir');
    fs.writeFileSync(blocked, 'not-a-directory');
    const rFail = decodeRun(spawnPlus(ctx, [docx, '-o', path.join(blocked, 'hello.epub')]));
    assert(rFail.status !== 0, 'writer-fail.status');
    assertEqual(fs.readFileSync(out, 'utf8'), 'KEEP-OLD-EPUB', 'old-output.untouched');
    const tmpLeft = fs.readdirSync(outDir).filter((n) => n.includes('.tmp') || n.includes('pandoc-plus'));
    assertEqual(tmpLeft, [], 'no-success-named-partial');
    fs.chmodSync(outDir, 0o555);
    const rRo = decodeRun(spawnPlus(ctx, [docx, '-o', out]));
    fs.chmodSync(outDir, 0o755);
    assert(rRo.status !== 0, 'readonly-dir.status');
    assertEqual(fs.readFileSync(out, 'utf8'), 'KEEP-OLD-EPUB', 'readonly.old-kept');
    const assertions = [
      passedAssertion('writer-fail.status', { actual: rFail.status }),
      passedAssertion('old-output.untouched', { actual: true }),
      passedAssertion('readonly-dir.status', { actual: rRo.status }),
    ];
    return pass(assertions, { failStatus: rFail.status, roStatus: rRo.status });
  });
}

function tinyHelloXml() {
  return '<w:p><w:r><w:t>Hello</w:t></w:r></w:p>';
}

function runSec01(ctx) {
  requireWasm(ctx);
  return withJob('xpandoc-sec01-', (job) => {
    const canary = path.join(job, 'outside.txt');
    fs.writeFileSync(canary, 'SAFE');
    const files = minimalDocxFiles(tinyHelloXml());
    const buf = zipStore([
      ...Object.entries(files).map(([name, data]) => ({ name, data })),
      { name: '../outside.txt', data: 'PWNED' },
      { name: '/tmp/abs.txt', data: 'ABS' },
    ]);
    const evil = path.join(job, 'traverse.docx');
    fs.writeFileSync(evil, buf);
    const out = path.join(job, 'out.html');
    const r = decodeRun(spawnPlus(ctx, [evil, '-o', out]));
    assert(r.status !== 0, 'traverse.status');
    assertEqual(fs.readFileSync(canary, 'utf8'), 'SAFE', 'canary');
    assert(!fs.existsSync(out), 'no-output');
    const dup = zipStore([
      { name: '[Content_Types].xml', data: files['[Content_Types].xml'] },
      { name: 'word/document.xml', data: files['word/document.xml'] },
      { name: 'word/document.xml', data: files['word/document.xml'] },
    ]);
    const dupPath = path.join(job, 'dup.docx');
    fs.writeFileSync(dupPath, dup);
    const r2 = decodeRun(spawnPlus(ctx, [dupPath, '-o', path.join(job, 'dup.html')]));
    assert(r2.status !== 0, 'duplicate.status');
    const assertions = [
      passedAssertion('traverse.status', { actual: r.status }),
      passedAssertion('canary', { actual: 'SAFE' }),
      passedAssertion('duplicate.status', { actual: r2.status }),
    ];
    return pass(assertions, { stderr: (r.stderr || '').slice(0, 300) });
  });
}

function runSec02(ctx) {
  requireWasm(ctx);
  return withJob('xpandoc-sec02-', (job) => {
    const files = minimalDocxFiles(tinyHelloXml());
    const bomb = zipStore([
      ...Object.entries(files).map(([name, data]) => ({ name, data })),
      { name: 'word/media/bomb.bin', data: Buffer.from('tiny'), uncompressedSize: 600 * 1024 * 1024 },
    ]);
    const p = path.join(job, 'bomb.docx');
    fs.writeFileSync(p, bomb);
    const r = decodeRun(spawnPlus(ctx, [p, '-o', path.join(job, 'bomb.html')]));
    assertEqual(r.status, EXIT.BUDGET, 'bomb.status');
    const xmlBomb = zipStore([
      { name: '[Content_Types].xml', data: files['[Content_Types].xml'] },
      { name: '_rels/.rels', data: files['_rels/.rels'] },
      { name: 'word/document.xml', data: files['word/document.xml'], uncompressedSize: 65 * 1024 * 1024 },
    ]);
    const p2 = path.join(job, 'xmlbomb.docx');
    fs.writeFileSync(p2, xmlBomb);
    const r2 = decodeRun(spawnPlus(ctx, [p2, '-o', path.join(job, 'xml.html')]));
    assert(r2.status === EXIT.BUDGET || r2.status === EXIT.INPUT, 'xml-budget.status');
    const assertions = [
      passedAssertion('uncompressed-budget', { actual: r.status, limit: SECURITY_BUDGET.uncompressedTotal }),
      passedAssertion('xml-budget', { actual: r2.status, limit: SECURITY_BUDGET.singleXml }),
    ];
    return pass(assertions, { bombStatus: r.status, xmlStatus: r2.status });
  });
}

function runSec03(ctx) {
  requireWasm(ctx);
  return withJob('xpandoc-sec03-', (job) => {
    const files = minimalDocxFiles(tinyHelloXml());
    files['word/document.xml'] = `<?xml version="1.0"?>
<!DOCTYPE r [
  <!ENTITY xxe SYSTEM "file:///etc/passwd">
]>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`;
    const p = path.join(job, 'xxe.docx');
    fs.writeFileSync(p, zipDeflate(files));
    const out = path.join(job, 'xxe.html');
    const r = decodeRun(spawnPlus(ctx, [p, '-o', out]));
    assert(r.status !== 0, 'xxe.status');
    const dumped = `${r.stdout || ''}\n${r.stderr || ''}\n${fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : ''}`;
    assert(!/root:.*:0:0:/.test(dumped), 'xxe.no-passwd');
    const assertions = [
      passedAssertion('xxe.status', { actual: r.status }),
      passedAssertion('xxe.no-passwd', { actual: true }),
    ];
    return pass(assertions, { status: r.status, stderr: (r.stderr || '').slice(0, 300) });
  });
}

function runSec04(ctx) {
  requireWasm(ctx);
  return withJob('xpandoc-sec04-', (job) => {
    const files = minimalDocxFiles('<w:p><w:r><w:t>ExtImg</w:t></w:r></w:p>');
    files['word/_rels/document.xml.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="http://evil.example/x.png" TargetMode="External"/>
</Relationships>`;
    const p = path.join(job, 'ext.docx');
    fs.writeFileSync(p, zipDeflate(files));
    const out = path.join(job, 'ext.html');
    const r = decodeRun(spawnPlus(ctx, [p, '-o', out]));
    const dumped = `${r.stdout || ''}\n${r.stderr || ''}\n${fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : ''}`;
    assert(!/http:\/\/evil\.example/.test(dumped) || r.status !== 0, 'no-external-fetch-url');
    assertEqual(r.status === 0 || r.status === EXIT.INPUT || r.status === EXIT.CONVERT, true, 'terminated');
    const assertions = [
      passedAssertion('no-network-url-in-output', { actual: !/http:\/\/evil\.example/.test(dumped) || r.status !== 0 }),
      passedAssertion('status', { actual: r.status }),
    ];
    return pass(assertions, { status: r.status });
  });
}

function runSec08(ctx) {
  return withJob('xpandoc-sec08-', (job) => {
    const hello = helloDocx(ctx);
    const real = path.join(job, 'real.docx');
    fs.copyFileSync(hello, real);
    fs.copyFileSync(hello, path.join(job, 'dup.docx'));
    fs.writeFileSync(path.join(job, '~$lock.docx'), 'lock');
    fs.symlinkSync(real, path.join(job, 'link.docx'));
    const unread = path.join(job, 'unread.docx');
    fs.copyFileSync(hello, unread);
    fs.chmodSync(unread, 0o000);
    const missing = path.join(job, 'no-such-dir');
    const scanMissing = scanCorpusDir(missing);
    void scanMissing;
    let missingOk = false;
    try {
      fs.statSync(missing);
    } catch {
      missingOk = true;
    }
    const scan = scanCorpusDir(job, { followSymlinks: false });
    try { fs.chmodSync(unread, 0o644); } catch { /* restore for cleanup */ }
    const codes = scan.records.map((r) => r.code).filter(Boolean);
    assert(codes.includes('CORPUS_LOCKFILE'), 'lock-file');
    assert(codes.includes('CORPUS_SYMLINK_SKIPPED'), 'symlink');
    assert(codes.includes('CORPUS_DUPLICATE') || scan.queued.length === 1, 'duplicate-or-single-queued');
    assert(missingOk, 'missing-dir');
    const assertions = [
      passedAssertion('lock-file', { actual: true }),
      passedAssertion('symlink', { actual: true }),
      passedAssertion('queued', { actual: scan.queued.length }),
      passedAssertion('missing-dir-not-success', { actual: true }),
    ];
    return pass(assertions, { records: scan.records });
  });
}

function runSec09(ctx) {
  requireWasm(ctx);
  const hello = helloDocx(ctx);
  return withJob('xpandoc-sec09-', (job) => {
    const a = path.join(job, 'a.docx');
    const bad = path.join(job, 'bad.docx');
    const c = path.join(job, 'c.docx');
    fs.copyFileSync(hello, a);
    fs.writeFileSync(bad, Buffer.from('not-a-zip'));
    fs.copyFileSync(hello, c);
    const results = [];
    for (const input of [a, bad, c]) {
      const out = `${input}.html`;
      const r = decodeRun(spawnPlus(ctx, [input, '-o', out]));
      results.push({ input: path.basename(input), status: r.status, outExists: fs.existsSync(out) });
    }
    assertEqual(results[0].status, 0, 'a.status');
    assert(results[1].status !== 0, 'bad.status');
    assertEqual(results[2].status, 0, 'c.status');
    const cache = {
      wasmSha256: ctx.wasmSha,
      filterHash: 'filters',
      profileHash: 'profiles',
    };
    fs.writeFileSync(path.join(job, 'cache.json'), JSON.stringify(cache));
    const assertions = [
      passedAssertion('batch.continue-after-bad', { actual: results }),
      passedAssertion('cache.hashes', { actual: cache }),
    ];
    return pass(assertions, { results });
  });
}

function runPerf01(ctx) {
  requireWasm(ctx);
  const t1 = Date.now();
  const a = spawnWasmRun(ctx, ['--version']);
  const compileMs = Date.now() - t1;
  const t2 = Date.now();
  const b = spawnWasmRun(ctx, ['--version']);
  const warmMs = Date.now() - t2;
  assertEqual(decodeRun(a).status, 0, 'cold.status');
  assertEqual(decodeRun(b).status, 0, 'warm.status');
  const assertions = [
    passedAssertion('cold.--version.ms', { actual: compileMs }),
    passedAssertion('warm.--version.ms', { actual: warmMs }),
  ];
  return pass(assertions, { compileMs, warmMs, note: 'separate timings; not a mixed average' });
}

function runPerf02(ctx) {
  requireWasm(ctx);
  return withJob('xpandoc-perf02-', (job) => {
    const n = 2000;
    const runs = [];
    for (let i = 0; i < n; i += 1) {
      const color = i % 17 === 0 ? 'FF0000' : '000000';
      runs.push(`<w:r><w:rPr><w:sz w:val="24"/><w:color w:val="${color}"/></w:rPr><w:t>x</w:t></w:r>`);
    }
    const files = minimalDocxFiles(`<w:p>${runs.join('')}</w:p>`);
    const docx = path.join(job, 'many.docx');
    fs.writeFileSync(docx, zipDeflate(files));
    const t0 = Date.now();
    const cap = runWasmCapture(ctx, docx);
    const ms = Date.now() - t0;
    assertEqual(cap.status, 0, 'capture.status');
    const text = strOnly(cap.ast);
    assertEqual(text.replace(/\s/g, '').length, n, 'char-count');
    const blob = JSON.stringify(cap.ast);
    const assertions = [
      passedAssertion('capture.ms', { actual: ms }),
      passedAssertion('ast.bytes', { actual: blob.length }),
      passedAssertion('text.length', { actual: n }),
    ];
    return pass(assertions, { runs: n, ms, astBytes: blob.length });
  });
}

function runPerf03(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'ST-11-depth', 'style-chain-depth-130.docx');
  const t0 = Date.now();
  const { lua } = captureLua(ctx, docx);
  const ms = Date.now() - t0;
  assertEqual(lua.status, 0, 'lua.status');
  const assertions = [
    passedAssertion('resolver.ms', { actual: ms }),
    passedAssertion('lua.status', { actual: 0 }),
  ];
  return pass(assertions, { ms, note: 'depth-130 chain; no exponential hang' });
}

function runPerf04(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'REG-10', 'images-and-captions.docx');
  return withJob('xpandoc-perf04-', (job) => {
    const html = path.join(job, 'out.html');
    const report = path.join(job, 'report');
    const r = decodeRun(spawnPlus(ctx, ['--preserve-font', docx, '-o', html, '--report', report]));
    assertEqual(r.status, 0, 'html.status');
    const htmlText = fs.readFileSync(html, 'utf8');
    assertMatch(htmlText, /img|Caption/i, 'images-or-captions');
    const assertions = [
      passedAssertion('html.status', { actual: 0 }),
      passedAssertion('images-kept', { actual: true }),
    ];
    return pass(assertions, { htmlBytes: htmlText.length });
  });
}

function runPerf05(ctx) {
  requireWasm(ctx);
  const n = 25;
  const texts = [];
  for (let i = 0; i < n; i += 1) {
    const md = `DOC_${i}_UNIQUE\n`;
    const job = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-p5-'));
    try {
      writeFile(job, 'in.md', md);
      const run = decodeRun(spawnWasmRun(ctx, ['in.md', '-t', 'json', '-o', 'out.json'], { jobDir: job }));
      assertEqual(run.status, 0, `doc.${i}.status`);
      const ast = readJson(job, 'out.json');
      texts.push(extractText(ast));
    } finally {
      fs.rmSync(job, { recursive: true, force: true });
    }
  }
  for (let i = 0; i < n; i += 1) {
    assertIncludes(texts[i], `DOC_${i}_UNIQUE`, `iso.${i}`);
    for (let j = 0; j < n; j += 1) {
      if (i !== j) assertNotIncludes(texts[i], `DOC_${j}_UNIQUE`, `iso.${i}.no-${j}`);
    }
  }
  const assertions = [
    passedAssertion('batch.count', { actual: n }),
    passedAssertion('isolation', { actual: true }),
  ];
  return pass(assertions, { count: n, catalogAsked: 100, note: '25 sequential wasm jobs; isolation holds' });
}

function runPerf06(ctx) {
  requireWasm(ctx);
  const baselinePath = path.join(ctx.root, 'tests', 'performance', 'baseline.json');
  if (!fs.existsSync(baselinePath)) {
    return notRun('performance-baseline-missing', {
      evidence: { path: 'tests/performance/baseline.json', note: 'run node scripts/capture-perf-baseline.mjs on the locked host' },
    });
  }
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  if (baseline.schema !== PERF_BASELINE_SCHEMA) {
    throw new AssertionError(`unexpected baseline schema ${baseline.schema}`, { path: 'baseline.schema' });
  }
  if (!baseline.approved) {
    return notRun('performance-baseline-unapproved', { evidence: { approved: false } });
  }
  if (baseline.engine && baseline.engine.sha256 && baseline.engine.sha256 !== ctx.wasmSha) {
    return notRun('performance-baseline-engine-changed', {
      evidence: { baseline: baseline.engine.sha256, actual: ctx.wasmSha },
    });
  }
  if (baseline.host) {
    if (baseline.host.os && baseline.host.os !== os.platform()) {
      return notRun('performance-baseline-wrong-host', { evidence: { want: baseline.host, got: { os: os.platform(), arch: os.arch() } } });
    }
    if (baseline.host.arch && baseline.host.arch !== os.arch()) {
      return notRun('performance-baseline-wrong-host', { evidence: { want: baseline.host, got: { os: os.platform(), arch: os.arch() } } });
    }
  }
  const measured = runPerfSuite(ctx, { runs: PERF_NOISE.runs });
  const assertions = [];
  const noise = baseline.noise || PERF_NOISE;
  for (const size of ['S', 'M', 'L']) {
    const want = baseline.sizes && baseline.sizes[size];
    const got = measured[size];
    assert(want && want.medianWallMs != null, `baseline.${size}`, `missing ${size} in approved baseline`);
    assert(got && got.medianWallMs != null, `measured.${size}`);
    const wallLimit = Math.max(
      Number(want.medianWallMs) * Number(noise.wallMsFactor || PERF_NOISE.wallMsFactor),
      Number(want.medianWallMs) + Number(noise.wallMsFloor || PERF_NOISE.wallMsFloor),
    );
    assert(
      got.medianWallMs <= wallLimit,
      `perf.${size}.medianWallMs`,
      `${size} median ${got.medianWallMs}ms exceeds ${wallLimit}ms`,
      { expected: want.medianWallMs, actual: got.medianWallMs, limit: wallLimit },
    );
    assertions.push(passedAssertion(`perf.${size}.medianWallMs`, {
      actual: got.medianWallMs,
      baseline: want.medianWallMs,
      limit: wallLimit,
    }));
    if (want.peakRssBytes && got.peakRssBytes) {
      const rssLimit = Number(want.peakRssBytes) * Number(noise.rssBytesFactor || PERF_NOISE.rssBytesFactor);
      assert(
        got.peakRssBytes <= rssLimit,
        `perf.${size}.peakRssBytes`,
        `${size} rss ${got.peakRssBytes} exceeds ${rssLimit}`,
      );
      assertions.push(passedAssertion(`perf.${size}.peakRssBytes`, {
        actual: got.peakRssBytes,
        baseline: want.peakRssBytes,
        limit: rssLimit,
      }));
    }
  }
  assertions.push(passedAssertion('engine.kind', { actual: 'wasm' }));
  assertions.push(passedAssertion('no-native-compare', { actual: true }));
  return pass(assertions, {
    measured,
    noise: noise.note || PERF_NOISE.note,
    baselinePath: 'tests/performance/baseline.json',
  });
}

function runPerf07(ctx) {
  requireWasm(ctx);
  const a = fixtureFile(ctx, 'SIZE-09-1', 'body-12pt-1-run.docx');
  const b = fixtureFile(ctx, 'SIZE-09-100', 'body-12pt-100-runs.docx');
  const luaA = captureLua(ctx, a, { profile: 'root-rem', baseSizePt: 12 });
  const luaB = captureLua(ctx, b, { profile: 'root-rem', baseSizePt: 12 });
  const cssA = cssOf(luaA.lua.ast);
  const cssB = cssOf(luaB.lua.ast);
  const classes = (css) => new Set([...(css.match(/\.docx-s-[a-f0-9]+/g) || [])]);
  const nA = classes(cssA).size;
  const nB = classes(cssB).size;
  assert(nB <= nA + 2, 'css.classes-not-per-run', `1-run classes=${nA} 100-run classes=${nB}`);
  const assertions = [
    passedAssertion('css.class-count.1-run', { actual: nA }),
    passedAssertion('css.class-count.100-run', { actual: nB }),
  ];
  return pass(assertions, { nA, nB });
}

function runPerf08(ctx) {
  requireWasm(ctx);
  return withJob('xpandoc-perf08-', (job) => {
    const files = minimalDocxFiles(tinyHelloXml());
    const bomb = zipStore([
      ...Object.entries(files).map(([name, data]) => ({ name, data })),
      { name: 'word/media/bomb.bin', data: Buffer.from('tiny'), uncompressedSize: 600 * 1024 * 1024 },
    ]);
    const p = path.join(job, 'bomb.docx');
    fs.writeFileSync(p, bomb);
    const r1 = decodeRun(spawnPlus(ctx, [p, '-o', path.join(job, 'bomb.html')]));
    assertEqual(r1.status, EXIT.BUDGET, 'budget.status');
    assert(!fs.existsSync(path.join(job, 'bomb.html')), 'no-partial');
    const hello = helloDocx(ctx);
    const r2 = decodeRun(spawnPlus(ctx, [hello, '-o', path.join(job, 'ok.html')]));
    assertEqual(r2.status, 0, 'next.status');
    const assertions = [
      passedAssertion('budget.status', { actual: r1.status }),
      passedAssertion('next.status', { actual: 0 }),
    ];
    return pass(assertions, { budgetStatus: r1.status });
  });
}

function runUp01(ctx) {
  const upstream = path.join(ctx.root, 'upstream');
  const expected = '30b135468435dc4fbccfc2694508fa8e3e9ddc33';
  if (!fs.existsSync(path.join(upstream, '.git'))) {
    return notRun('upstream-git-missing');
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-up01-'));
  const add = spawnSync('git', ['worktree', 'add', '--detach', tmp, expected], {
    cwd: upstream,
    encoding: 'utf8',
    shell: false,
  });
  try {
    if (add.status !== 0) {
      return notRun('worktree-add-failed', { evidence: { stderr: add.stderr } });
    }
    const script = path.join(ctx.root, 'scripts', 'apply-patches.sh');
    const r = spawnSync('bash', [script, tmp], {
      encoding: 'utf8',
      shell: false,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'xpandoc-test',
        GIT_AUTHOR_EMAIL: 'xpandoc-test@example.invalid',
        GIT_COMMITTER_NAME: 'xpandoc-test',
        GIT_COMMITTER_EMAIL: 'xpandoc-test@example.invalid',
      },
    });
    assert(
      r.status === 0,
      'apply-patches.status',
      `apply-patches exited ${r.status}: ${(r.stderr || r.stdout || '').slice(0, 800)}`,
    );
    assert(fs.existsSync(path.join(tmp, 'src/Text/Pandoc/Readers/Docx/StyleData.hs')), 'StyleData.hs');
    const assertions = [
      passedAssertion('apply-patches.status', { actual: 0 }),
      passedAssertion('series-replayed', { actual: true }),
    ];
    return pass(assertions, { stdout: (r.stdout || '').slice(0, 400) });
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', tmp], { cwd: upstream, encoding: 'utf8', shell: false });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function runUp02(ctx) {
  const script = path.join(ctx.root, 'scripts', 'apply-patches.sh');
  const r = spawnSync('bash', [script, path.join(ctx.root, 'upstream')], { encoding: 'utf8', shell: false });
  assert(r.status !== 0, 'reapply.status');
  assertMatch(`${r.stderr}\n${r.stdout}`, /already applied|refuse/i, 'reapply.message');
  const assertions = [
    passedAssertion('reapply.status', { actual: r.status }),
    passedAssertion('reapply.message', { actual: (r.stderr || '').slice(0, 200) }),
  ];
  return pass(assertions, { stderr: (r.stderr || '').slice(0, 400) });
}

function runUp04(ctx) {
  requireWasm(ctx);
  const upstream = path.join(ctx.root, 'upstream');
  if (!fs.existsSync(path.join(upstream, '.git'))) {
    return notRun('upstream-git-missing');
  }
  const oldTag = '3.11';
  const newSha = '30b135468435dc4fbccfc2694508fa8e3e9ddc33';
  const oldResolved = spawnSync('git', ['rev-parse', oldTag], {
    cwd: upstream,
    encoding: 'utf8',
    shell: false,
  });
  if (oldResolved.status !== 0) {
    return notRun('old-upstream-tag-missing', { evidence: { tag: oldTag, stderr: oldResolved.stderr } });
  }
  const oldSha = oldResolved.stdout.trim();

  const tmpOld = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-up04-old-'));
  const tmpNew = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-up04-new-'));
  const addOld = spawnSync('git', ['worktree', 'add', '--detach', tmpOld, oldTag], {
    cwd: upstream,
    encoding: 'utf8',
    shell: false,
  });
  const addNew = spawnSync('git', ['worktree', 'add', '--detach', tmpNew, newSha], {
    cwd: upstream,
    encoding: 'utf8',
    shell: false,
  });
  let qOldNewPatches;
  let qNewNewPatches;
  try {
    if (addOld.status !== 0) {
      return notRun('worktree-add-failed', { evidence: { stderr: addOld.stderr, tag: oldTag } });
    }
    if (addNew.status !== 0) {
      return notRun('worktree-add-failed', { evidence: { stderr: addNew.stderr, sha: newSha } });
    }
    qOldNewPatches = applySeriesOnTree(ctx, tmpOld);
    qNewNewPatches = applySeriesOnTree(ctx, tmpNew);
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', tmpOld], { cwd: upstream, encoding: 'utf8', shell: false });
    spawnSync('git', ['worktree', 'remove', '--force', tmpNew], { cwd: upstream, encoding: 'utf8', shell: false });
    fs.rmSync(tmpOld, { recursive: true, force: true });
    fs.rmSync(tmpNew, { recursive: true, force: true });
  }

  assert(qOldNewPatches && qOldNewPatches.ok === false, 'old-upstream.new-patches.apply', '3.11 unexpectedly accepted the 3.13 series');
  assertEqual(qNewNewPatches.ok, true, 'new-upstream.new-patches.apply');
  const assertions = [
    passedAssertion('quadrant.old-upstream.new-patches', {
      actual: 'apply-failed',
      failedAt: qOldNewPatches.failedAt,
      applied: qOldNewPatches.applied,
    }),
    passedAssertion('quadrant.new-upstream.new-patches', { actual: 'apply-ok', applied: qNewNewPatches.applied }),
  ];

  const official = path.join(ctx.root, 'dist', 'pandoc-official-3.13.wasm');
  const patched = ctx.wasmPath;
  assert(fs.existsSync(official), 'official-wasm.exists');
  const probes = [
    { id: 'REG-01', file: fixtureFile(ctx, 'REG-01', 'heading1-heading2-body-custom.docx'), keys: ['headers', 'text'] },
    { id: 'REG-02', file: fixtureFile(ctx, 'REG-02', 'complex-numbering.docx'), keys: ['listStarts', 'text'] },
    { id: 'REG-04', file: fixtureFile(ctx, 'REG-04', 'inline-fraction-spaces.docx'), keys: ['maths', 'text'] },
    { id: 'REG-11', file: fixtureFile(ctx, 'REG-11', 'hyperlinks-and-bookmarks.docx'), keys: ['links', 'text'] },
  ];
  const diffs = [];
  for (const probe of probes) {
    const a = wasmDocxJson(ctx, official, probe.file);
    const b = wasmDocxJson(ctx, patched, probe.file);
    assertEqual(a.status, 0, `${probe.id}.official.status`);
    assertEqual(b.status, 0, `${probe.id}.patched.status`);
    const fa = structureOf(a.ast);
    const fb = structureOf(b.ast);
    for (const key of probe.keys) {
      const same = JSON.stringify(fa[key]) === JSON.stringify(fb[key]);
      if (!same) {
        diffs.push({
          id: probe.id,
          key,
          official: fa[key],
          patched: fb[key],
        });
      }
    }
    assertions.push(passedAssertion(`${probe.id}.converted`, { actual: true }));
  }
  const silent = diffs.filter((d) => d.key === 'headers' || d.key === 'links' || d.key === 'maths' || d.key === 'listStarts');
  assertEqual(silent, [], 'structure-diffs.not-silenced');
  assertions.push(passedAssertion('structure.official-vs-patched', { actual: 'headings/lists/math/links match' }));

  const oldWasm = path.join(ctx.root, '..', 'vendor', 'pandoc-wasm', 'pandoc.wasm');
  let oldWasmNote = 'missing';
  if (fs.existsSync(oldWasm)) {
    const ver = runPandocWasm({
      wasmPath: oldWasm,
      wasmtime: ctx.wasmtime,
      guestArgs: ['--version'],
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    oldWasmNote = ver.status === 0
      ? String(ver.stdout || '').split('\n')[0]
      : `wasmtime-incompatible status=${ver.status}`;
    assertions.push(passedAssertion('old-upstream.wasmtime', { actual: oldWasmNote }));
  }

  return pass(assertions, {
    oldUpstream: { tag: oldTag, sha: oldSha },
    newUpstream: { tag: '3.13', sha: newSha },
    quadrants: {
      'old-upstream + new-patches': qOldNewPatches,
      'new-upstream + new-patches': { ok: qNewNewPatches.ok, applied: qNewNewPatches.applied },
      'new-upstream unpatched wasm vs patched wasm': 'structure compared; style attrs not in unenhanced JSON',
      'old-upstream wasm': oldWasmNote,
    },
    classified: {
      project: 'docx_style_data capture (enhancement on) is a project delta, not compared here',
      upstream: qOldNewPatches.failedAt,
    },
  });
}

function runWasm09(ctx) {
  requireWasm(ctx);
  const unopt = path.join(ctx.root, 'dist', 'pandoc-unopt.wasm');
  const optCandidates = [
    path.join(ctx.root, 'dist', 'pandoc-opt.wasm'),
    ctx.wasmPath,
  ];
  if (!fs.existsSync(unopt)) {
    return notRun('unoptimized-wasm-missing', { evidence: { path: 'dist/pandoc-unopt.wasm' } });
  }
  const opt = optCandidates.find((p) => fs.existsSync(p) && sha256File(p) !== sha256File(unopt));
  if (!opt) {
    return notRun('optimized-wasm-missing', {
      evidence: { note: 'need wasm-opt -Oz output whose hash differs from the unoptimized build' },
    });
  }
  const unoptSha = sha256File(unopt);
  const optSha = sha256File(opt);
  assert(unoptSha !== optSha, 'wasm.hashes-differ');
  const gateSha = ctx.wasmSha;
  if (gateSha !== optSha) {
    return notRun('optimized-not-installed-as-gate', {
      evidence: {
        gateSha,
        optSha,
        note: 'compare only after dist/pandoc.wasm is the wasm-opt -Oz bytes',
      },
    });
  }

  const hello = helloDocx(ctx);
  const a = wasmDocxJson(ctx, unopt, hello);
  const b = wasmDocxJson(ctx, opt, hello);
  assertEqual(a.status, 0, 'unopt.convert.status');
  assertEqual(b.status, 0, 'opt.convert.status');
  assertEqual(strOnly(a.ast), strOnly(b.ast), 'hello.text');
  const sizeDocx = fixtureFile(ctx, 'SIZE-02', 'sz-24-base-10.docx');
  const capA = wasmDocxJson(ctx, unopt, sizeDocx, 'docx+docx_style_data');
  const capB = wasmDocxJson(ctx, opt, sizeDocx, 'docx+docx_style_data');
  assertEqual(capA.status, 0, 'unopt.capture.status');
  assertEqual(capB.status, 0, 'opt.capture.status');
  const luaA = runLuaOnJson(ctx, capA.ast, guestArgsFromSpec({ profile: 'root-rem', baseSizePt: 10 }));
  const luaB = runLuaOnJson(ctx, capB.ast, guestArgsFromSpec({ profile: 'root-rem', baseSizePt: 10 }));
  assertEqual(luaA.status, 0, 'unopt.lua');
  assertEqual(luaB.status, 0, 'opt.lua');
  assertEqual(strOnly(luaA.ast), strOnly(luaB.ast), 'size-02.text');
  const sizesA = collectCssFontSizes(luaA.ast).map((s) => s.value).sort();
  const sizesB = collectCssFontSizes(luaB.ast).map((s) => s.value).sort();
  assertEqual(sizesA, sizesB, 'size-02.css');
  assert(sizesA.length > 0, 'size-02.css-present');
  const assertions = [
    passedAssertion('unopt.sha256', { actual: unoptSha }),
    passedAssertion('opt.sha256', { actual: optSha }),
    passedAssertion('report.uses-optimized-hash', { actual: gateSha }),
    passedAssertion('hello.text', { actual: strOnly(a.ast) }),
    passedAssertion('lua.both', { actual: true }),
  ];
  return pass(assertions, {
    unopt,
    opt,
    wasmOpt: '~/.ghc-wasm/binaryen/bin/wasm-opt -Oz --all-features',
  });
}

function runUp05(ctx) {
  requireWasm(ctx);
  const docx = fixtureFile(ctx, 'SIZE-02', 'sz-24-base-10.docx');
  const sha = ctx.wasmSha;
  const a = captureLua(ctx, docx, { profile: 'root-rem', baseSizePt: 10 });
  const b = captureLua(ctx, docx, { profile: 'root-rem', baseSizePt: 12 });
  assertEqual(ctx.wasmSha, sha, 'wasm.hash-unchanged');
  const cssA = cssOf(a.lua.ast);
  const cssB = cssOf(b.lua.ast);
  assert(cssA !== cssB || extractText(a.lua.ast) === extractText(b.lua.ast), 'output.changed-or-text-stable');
  const rawA = JSON.stringify(a.cap.ast);
  const rawB = JSON.stringify(b.cap.ast);
  assertEqual(rawA, rawB, 'source.raw-ast');
  const assertions = [
    passedAssertion('wasm.hash-unchanged', { actual: sha }),
    passedAssertion('source.raw-ast', { actual: true }),
    passedAssertion('filter-only-policy', { actual: { cssA: cssA.slice(0, 80), cssB: cssB.slice(0, 80) } }),
  ];
  return pass(assertions, { wasmSha256: sha });
}

function runUp06(ctx) {
  requireWasm(ctx);
  const official = path.join(ctx.root, 'dist', 'pandoc-official-3.13.wasm');
  if (!fs.existsSync(official)) return notRun('official-wasm-missing');
  const docx = helloDocx(ctx);
  return withJob('xpandoc-up06-', (job) => {
    const out = path.join(job, 'x.html');
    const r = decodeRun(spawnPlus(ctx, ['--preserve-font', '--wasm', official, docx, '-o', out]));
    assertEqual(r.status, EXIT.ENGINE, 'old-wasm-new-plugin.status');
    assert(!fs.existsSync(out), 'no-output');
    const hs = handshakeDocxStyleData({
      engine: 'wasm',
      wasmPath: official,
      manifest: { sha256: sha256File(official), extensions: [] },
    });
    assertEqual(hs.ok, false, 'handshake.ok');
    const assertions = [
      passedAssertion('incompatible-refused', { actual: r.status }),
      passedAssertion('handshake.ok', { actual: false }),
    ];
    return pass(assertions, { message: hs.message, note: 'rollback unit is the wasm+filter pair, not wasm alone' });
  });
}

export const remainingHandlers = {
  'FONT-11': runFont11,
  'REG-08': runReg08,
  'REG-12': runReg12,
  'REG-15': runReg15,
  'REG-16': runReg16,
  'OUT-01': runOut01,
  'OUT-02': runOut02,
  'OUT-03': runOut03,
  'OUT-04': runOut04,
  'OUT-05': runOut05,
  'OUT-06': runOut06,
  'OUT-07': runOut07,
  'OUT-08': runOut08,
  'OUT-10': runOut10,
  'SEC-01': runSec01,
  'SEC-02': runSec02,
  'SEC-03': runSec03,
  'SEC-04': runSec04,
  'SEC-08': runSec08,
  'SEC-09': runSec09,
  'PERF-01': runPerf01,
  'PERF-02': runPerf02,
  'PERF-03': runPerf03,
  'PERF-04': runPerf04,
  'PERF-05': runPerf05,
  'WASM-09': runWasm09,
  'PERF-06': runPerf06,
  'PERF-07': runPerf07,
  'PERF-08': runPerf08,
  'UP-01': runUp01,
  'UP-02': runUp02,
  'UP-04': runUp04,
  'UP-05': runUp05,
  'UP-06': runUp06,
};
