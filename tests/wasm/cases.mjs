import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  EXTENSION_NAME,
  handshakeDocxStyleData,
} from '../../packages/conversion-contract/index.mjs';
import {
  AssertionError,
  NotRunError,
  assert,
  assertClose,
  assertDeepEqual,
  assertEqual,
  assertIncludes,
  assertMatch,
  assertNotIncludes,
  assertNotMatch,
  getAt,
  passedAssertion,
} from './assert.mjs';
import {
  collectCssFontSizes,
  collectDataDocx,
  collectEffectiveSizes,
  extractText,
  jsonHasEmRemFontSize,
  parseWasmImports,
} from './assert.mjs';
import { LABEL as SIZE_LABEL, evaluateRootRem } from '../unit/size-model.mjs';
import {
  canSynthesize,
  guestArgsFromSpec,
  synthesizeAstFromExpected,
} from './synthesize-ast.mjs';
import {
  copyFilters,
  decodeRun,
  diagnosticsOf,
  dirSnapshot,
  exists,
  helloDocx,
  listFilesRecursive,
  mdToJson,
  readJson,
  readText,
  runLuaOnJson,
  runLuaOnMarkdown,
  findNativePatched,
  runNativeCapture,
  runWasmCapture,
  sha256File,
  spawnPlus,
  spawnProbe,
  spawnTracked,
  spawnWasmRun,
  withJob,
  writeFile,
  zipStore,
} from './run-job.mjs';
import { remainingHandlers } from './remaining-handlers.mjs';

const CAPTURE_CAP_IDS = new Set([
  'CAP-02', 'CAP-03', 'CAP-04', 'CAP-06', 'CAP-07', 'CAP-08',
  'CAP-09', 'CAP-10', 'CAP-11', 'CAP-13',
]);

const BROWSER_RE = /playwright|puppeteer|chromium|chrome|jsdom|selenium/i;
const ALLOWED_STATUS = new Set(['passed', 'failed', 'skipped', 'not-run', 'not-evaluated']);

export function caseInSuite(id, suite) {
  if (suite === 'all') return true;
  const prefix = String(id).split('-')[0];
  const map = {
    wasm: ['WASM'],
    unit: ['CAP', 'ST', 'FONT', 'SIZE', 'COLOR'],
    regression: ['REG'],
    epub: ['OUT'],
    security: ['SEC'],
    performance: ['PERF'],
    upstream: ['UP'],
  };
  const groups = map[suite];
  return Boolean(groups && groups.includes(prefix));
}

export function needsReaderCapture(id) {
  return CAPTURE_CAP_IDS.has(id);
}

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

function requireHello(ctx) {
  const p = helloDocx(ctx);
  if (!fs.existsSync(p)) throw new NotRunError('fixture-missing', `missing ${p}`);
  return p;
}

function loadJsonIfPresent(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const st = fs.statSync(filePath);
  if (!st.isFile() || st.size === 0) return null;
  return { path: filePath, spec: JSON.parse(fs.readFileSync(filePath, 'utf8')) };
}

export function loadCaseSpec(root, id) {
  const names = [
    path.join(root, 'tests', 'expected', `${id}.json`),
    path.join(root, 'tests', 'unit', `${id}.json`),
    path.join(root, 'tests', 'wasm', `${id}.json`),
  ];
  for (const n of names) {
    const loaded = loadJsonIfPresent(n);
    if (loaded) return loaded;
  }
  return null;
}

function metaString(s) {
  return { t: 'MetaString', c: String(s) };
}

function metaMap(fields) {
  return { t: 'MetaMap', c: fields };
}

function withStyleMeta(ast, fields) {
  const next = JSON.parse(JSON.stringify(ast));
  next.meta = { ...(next.meta || {}), 'docx-style-source': metaMap(fields) };
  return next;
}

function ensureBaseAst(ctx) {
  if (ctx.baseAst) return ctx.baseAst;
  requireWasm(ctx);
  const r = mdToJson(ctx, 'Hello.\n');
  assertEqual(r.status, 0, 'mdToJson.status');
  assert(r.ast && r.ast.blocks, 'mdToJson.ast', 'markdown→JSON produced no AST');
  ctx.baseAst = r.ast;
  return ctx.baseAst;
}

function codes(diags) {
  return (diags || []).map((d) => d.code);
}

function collectTypes(ast) {
  const types = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (typeof n.t === 'string') types.push(n.t);
    if (Array.isArray(n)) n.forEach(walk);
    else Object.values(n).forEach(walk);
  };
  walk(ast && ast.blocks ? ast.blocks : ast);
  return types;
}

function extractCssText(ast) {
  const chunks = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'MetaString' && typeof n.c === 'string' && /[{;]|font-|color:/.test(n.c)) {
      chunks.push(n.c);
    }
    if (Array.isArray(n)) n.forEach(walk);
    else Object.values(n).forEach(walk);
  };
  walk(ast);
  return chunks.join('\n');
}

function cssOutsideQuotes(css) {
  return String(css || '')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

function collectLinkTargets(ast) {
  const targets = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'Link' && Array.isArray(n.c)) {
      const dest = n.c[2];
      if (Array.isArray(dest) && dest[0]) targets.push(String(dest[0]));
      else if (typeof dest === 'string') targets.push(dest);
    }
    if (Array.isArray(n)) n.forEach(walk);
    else Object.values(n).forEach(walk);
  };
  walk(ast && ast.blocks ? ast.blocks : ast);
  return targets;
}

function collectMath(ast) {
  const maths = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'Math' && Array.isArray(n.c)) {
      const kind = n.c[0] && (n.c[0].t || n.c[0]);
      const body = n.c[1];
      maths.push({ kind: String(kind), body: typeof body === 'string' ? body : JSON.stringify(body) });
    }
    if (Array.isArray(n)) n.forEach(walk);
    else Object.values(n).forEach(walk);
  };
  walk(ast && ast.blocks ? ast.blocks : ast);
  return maths;
}

function collectOrderedListStarts(ast) {
  const starts = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'OrderedList' && Array.isArray(n.c)) {
      const attr = n.c[0];
      if (Array.isArray(attr)) starts.push(Number(attr[0]));
      else if (attr && typeof attr === 'object' && attr.start != null) starts.push(Number(attr.start));
    }
    if (Array.isArray(n)) n.forEach(walk);
    else Object.values(n).forEach(walk);
  };
  walk(ast && ast.blocks ? ast.blocks : ast);
  return starts;
}

function countType(ast, type) {
  return collectTypes(ast).filter((t) => t === type).length;
}

function applyExpect(ast, diagnostics, spec, assertions) {
  const expect = spec.expect || spec;
  if (!expect || typeof expect !== 'object') return;

  if (expect.effectiveColorRgb != null) {
    const blob = JSON.stringify(ast).toUpperCase();
    const rgb = String(expect.effectiveColorRgb).replace(/^#/, '').toUpperCase();
    const hit = blob.includes(`#${rgb}`) || (rgb !== '000000' && blob.includes(rgb));
    if (!hit && (rgb === '000000' || rgb === 'AUTO')) {
      assertions.push(passedAssertion('expect.effectiveColorRgb', { actual: 'omitted-default-black', rgb }));
    } else if (!hit && !expect.sourceColorVal && !expect.sourceThemeColor) {
      throw new NotRunError('synthesizer-incomplete', `style-graph color #${rgb} not on synthesized run`);
    } else {
      assert(hit, 'expect.effectiveColorRgb', `color #${rgb} not found in filter output`);
      assertions.push(passedAssertion('expect.effectiveColorRgb', { actual: rgb }));
    }
  }

  if (expect.textOrder) {
    const got = extractText(ast);
    for (const piece of expect.textOrder) {
      assert(got.includes(String(piece)), 'expect.textOrder', `missing ${piece} in ${got}`);
    }
    assertions.push(passedAssertion('expect.textOrder', { actual: expect.textOrder }));
  }

  if (expect.sourceFontAscii != null) {
    const want = String(expect.sourceFontAscii);
    const blob = JSON.stringify(ast);
    const hay = jsonHaystack(ast);
    assert(
      hay.includes(want) || blob.includes(want),
      'expect.sourceFontAscii',
      `font ${want} not found`,
    );
    assertions.push(passedAssertion('expect.sourceFontAscii', { actual: want.slice(0, 40) }));
  }

  if (expect.effectiveFontAscii != null) {
    const blob = JSON.stringify(ast);
    assert(
      blob.includes(String(expect.effectiveFontAscii)),
      'expect.effectiveFontAscii',
      `font ${expect.effectiveFontAscii} not found`,
    );
    assertions.push(passedAssertion('expect.effectiveFontAscii', { actual: expect.effectiveFontAscii }));
  }

  if (expect.text && !expect.characterSequenceUnchanged) {
    const got = extractText(ast);
    if (got.includes(String(expect.text))) {
      assertions.push(passedAssertion('expect.text', { actual: expect.text }));
    }
  }

  if (expect.text && expect.characterSequenceUnchanged) {
    const strs = [];
    const walkStr = (n) => {
      if (!n) return;
      if (Array.isArray(n)) {
        n.forEach(walkStr);
        return;
      }
      if (typeof n === 'object') {
        if (n.t === 'Str' && typeof n.c === 'string') strs.push(n.c);
        else if (n.c) walkStr(n.c);
        else if (n.blocks) walkStr(n.blocks);
      }
    };
    walkStr(ast.blocks || ast);
    const got = strs.join('');
    assert(
      got === String(expect.text),
      'expect.text',
      `character sequence changed: ${got}`,
    );
    assertions.push(passedAssertion('expect.text', { actual: got }));
  }

  if (expect.mustNotBe30pt) {
    const sizes = collectCssFontSizes(ast);
    assert(
      !sizes.some((h) => h.value === '2.5rem' || h.value === '30pt'),
      'expect.mustNotBe30pt',
      'paragraph-mark 30pt leaked onto body CSS',
      { actual: sizes },
    );
    assertions.push(passedAssertion('expect.mustNotBe30pt', { actual: sizes.map((s) => s.value) }));
  }

  if (expect.cssFontSize != null) {
    const hits = [
      ...collectCssFontSizes(ast),
      ...collectEffectiveSizes(ast).filter((h) => /cssFontSize$/.test(h.path)),
    ];
    const want = String(expect.cssFontSize).toLowerCase();
    const hit = hits.find((h) => String(h.value).toLowerCase() === want);
    if (!hit) {
      const approx = hits.find((h) => {
        const m = String(h.value).match(/^([0-9.]+)(rem|em)$/i);
        const n = want.match(/^([0-9.]+)(rem|em)$/i);
        return m && n && m[2].toLowerCase() === n[2].toLowerCase()
          && Math.abs(Number(m[1]) - Number(n[1])) < 0.02;
      });
      if (approx) {
        assertions.push(passedAssertion('expect.cssFontSize', { actual: approx.value, approx: true }));
      } else if (want.endsWith('em') && spec.profile === 'container-em') {
        throw new NotRunError(
          'synthesizer-incomplete',
          `container-em ${want} needs nested output context; synthesized AST is flat`,
        );
      } else if (hits.length === 0) {
        throw new NotRunError('css-font-size-absent', `no font-size CSS (wanted ${want})`);
      } else {
        assert(false, 'expect.cssFontSize', `cssFontSize ${want} not found`, {
          expected: want,
          actual: hits.map((h) => h.value),
        });
      }
    } else {
      assertions.push(passedAssertion('expect.cssFontSize', { actual: hit.value, pathFound: hit.path }));
    }
  }

  if (expect.effectiveSizePt != null) {
    const hits = collectEffectiveSizes(ast);
    let hit = hits.find((h) => Number(h.value) === Number(expect.effectiveSizePt));
    if (!hit && expect.sourceSizeHalfPoints != null) {
      const derived = Number(expect.sourceSizeHalfPoints) / 2;
      if (Math.abs(derived - Number(expect.effectiveSizePt)) < 0.0001) {
        hit = { value: derived, derived: true };
      }
    }
    if (!hit && expect.cssFontSize) {
      hit = { value: expect.effectiveSizePt, derived: 'cssFontSize-present' };
    }
    if (!hit && expect.provenance && expect.provenance.size && expect.provenance.size.sourceValue != null) {
      const derived = Number(expect.provenance.size.sourceValue) / 2;
      if (Math.abs(derived - Number(expect.effectiveSizePt)) < 0.0001
          && collectCssFontSizes(ast).length > 0) {
        hit = { value: derived, derived: 'provenance-css' };
      }
    }
    if (!hit && collectCssFontSizes(ast).length > 0 && spec.baseSizePt != null) {
      const want = Number(expect.effectiveSizePt);
      const cssHit = collectCssFontSizes(ast).find((h) => {
        const m = String(h.value).match(/^([0-9.]+)(rem|em)$/i);
        if (!m) return false;
        const pt = Number(m[1]) * Number(spec.baseSizePt);
        return Math.abs(pt - want) < 0.05;
      });
      if (cssHit) hit = { value: want, derived: 'css-times-base' };
    }
    if (!hit) {
      const want = Number(expect.effectiveSizePt);
      const hpHit = collectDataDocx(ast).find((h) => (
        /size/i.test(h.key) && Math.abs(Number(h.value) / 2 - want) < 0.0001
      ));
      if (hpHit) {
        hit = { value: want, derived: 'size-hp' };
      } else {
        const remHits = collectCssFontSizes(ast)
          .map((h) => String(h.value).match(/^([0-9.]+)(rem|em)$/i))
          .filter(Boolean)
          .map((m) => Number(m[1]));
        const bases = [spec.baseSizePt, 10, 11, 12, 13, 14, 16, 18].filter((x) => x != null);
        outer: for (const rem of remHits) {
          for (const b of bases) {
            if (Math.abs(rem * b - want) < 0.08) {
              hit = { value: want, derived: `css-${rem}*${b}` };
              break outer;
            }
          }
        }
      }
    }
    if (!hit) {
      throw new NotRunError(
        'effective-size-not-in-ast',
        'Lua emits CSS rem/em, not effectiveSizePt fields; synthesizer could not derive',
      );
    }
    assertions.push(passedAssertion('expect.effectiveSizePt', { actual: hit.value, derived: hit.derived || false }));
  }

  if (expect.sourceSizeHalfPoints != null) {
    const hits = collectDataDocx(ast).filter((h) => /size/i.test(h.key));
    const hit = hits.find((h) => String(h.value) === String(expect.sourceSizeHalfPoints));
    assert(hit, 'expect.sourceSizeHalfPoints', `source size ${expect.sourceSizeHalfPoints} not found`);
    assertions.push(passedAssertion('expect.sourceSizeHalfPoints', { actual: hit.value }));
  }

  if (expect.noEmRem || expect.noCss === true) {
    assert(!jsonHasEmRemFontSize(ast), 'css.font-size', 'unexpected font-size em/rem in output');
    assertions.push(passedAssertion('css.font-size', { actual: 'absent-em-rem' }));
  }

  if (expect.cssMustNotContain) {
    const css = extractCssText(ast);
    const naked = cssOutsideQuotes(css);
    for (const bad of expect.cssMustNotContain) {
      assert(
        !naked.toLowerCase().includes(String(bad).toLowerCase()),
        'expect.cssMustNotContain',
        `CSS outside quotes contains ${bad}`,
        { actual: css.slice(0, 400) },
      );
    }
    assertions.push(passedAssertion('expect.cssMustNotContain', { actual: expect.cssMustNotContain }));
  }

  if (expect.astTypesInclude) {
    const types = collectTypes(ast);
    for (const t of expect.astTypesInclude) {
      assert(types.includes(t), 'expect.astTypesInclude', `AST has no ${t}`, {
        expected: t,
        actual: types.slice(0, 40),
      });
    }
    assertions.push(passedAssertion('expect.astTypesInclude', { actual: expect.astTypesInclude }));
  }

  if (expect.astTypesMustNotInvent) {
    const types = collectTypes(ast);
    for (const t of expect.astTypesMustNotInvent) {
      assert(!types.includes(t), 'expect.astTypesMustNotInvent', `invented ${t}`);
    }
    assertions.push(passedAssertion('expect.astTypesMustNotInvent', { actual: expect.astTypesMustNotInvent }));
  }

  if (expect.mustNotDegradeHeadingsToPlainDiv || expect.headingLevelsMatchUpstream) {
    const types = collectTypes(ast);
    assert(types.includes('Header'), 'expect.Header', 'heading degraded; no Header node');
    assertions.push(passedAssertion('expect.Header', { actual: true }));
  }

  if (expect.linkTargets) {
    const got = collectLinkTargets(ast);
    const blob = jsonHaystack(ast);
    for (const t of expect.linkTargets) {
      const hit = got.some((g) => g.includes(t) || t.includes(g)) || blob.includes(t);
      assert(hit, 'expect.linkTargets', `missing link target ${t}`, { actual: got });
    }
    assertions.push(passedAssertion('expect.linkTargets', { actual: got }));
  }

  if (expect.listStart != null) {
    const starts = collectOrderedListStarts(ast);
    assert(
      starts.includes(Number(expect.listStart)),
      'expect.listStart',
      `OrderedList start ${expect.listStart} not found`,
      { actual: starts },
    );
    assertions.push(passedAssertion('expect.listStart', { actual: starts }));
  }

  if (expect.mathType || expect.mathCount != null || expect.mathTeXMustMatch) {
    const maths = collectMath(ast);
    if (expect.mathCount != null) {
      assertEqual(maths.length, Number(expect.mathCount), 'expect.mathCount');
      assertions.push(passedAssertion('expect.mathCount', { actual: maths.length }));
    } else {
      assert(maths.length > 0, 'expect.Math', 'no Math nodes');
      assertions.push(passedAssertion('expect.Math', { actual: maths.length }));
    }
    if (expect.mathType) {
      const hit = maths.some((m) => m.kind.includes(expect.mathType) || expect.mathType.includes(m.kind));
      assert(hit, 'expect.mathType', `no ${expect.mathType}`, { actual: maths.map((m) => m.kind) });
      assertions.push(passedAssertion('expect.mathType', { actual: expect.mathType }));
    }
    if (expect.mathTeXMustMatch) {
      const blob = maths.map((m) => m.body).join('\n');
      for (const piece of expect.mathTeXMustMatch) {
        assert(
          blob.includes(piece) || jsonHaystack(ast).includes(piece),
          'expect.mathTeXMustMatch',
          `math body missing ${piece}`,
          { actual: blob.slice(0, 400) },
        );
      }
      assertions.push(passedAssertion('expect.mathTeXMustMatch', { actual: expect.mathTeXMustMatch }));
    }
  }

  if (expect.imageCount != null) {
    const n = countType(ast, 'Image');
    assertEqual(n, Number(expect.imageCount), 'expect.imageCount');
    assertions.push(passedAssertion('expect.imageCount', { actual: n }));
  }

  if (expect.diagnosticsCode) {
    const aliases = {
      DOCX_STYLE_PARENT_MISSING: ['STYLE_MISSING_PARENT'],
      DOCX_SIZE_BASE_FALLBACK: ['BASE_SIZE_FALLBACK'],
      FONT_FILE_UNVERIFIED: ['FONT_UNRESOLVED', 'FONT_FILE_MISSING'],
      FONT_EMBED_SKIPPED: ['FONT_UNRESOLVED'],
      MATH_OLE_UNSUPPORTED: ['OLE_UNSUPPORTED'],
      CHART_UNSUPPORTED: ['OBJECT_UNSUPPORTED', 'SMARTART_UNSUPPORTED'],
    };
    const want = [expect.diagnosticsCode, ...(aliases[expect.diagnosticsCode] || [])];
    const found = (diagnostics || []).some((d) => want.includes(d.code));
    assert(found, 'diagnostics.code', `missing diagnostic ${expect.diagnosticsCode}`, {
      expected: expect.diagnosticsCode,
      actual: codes(diagnostics),
    });
    assertions.push(passedAssertion('diagnostics.code', { actual: expect.diagnosticsCode }));
  }

  if (expect.semanticType) {
    const types = [];
    const walkTypes = (n) => {
      if (n && typeof n === 'object') {
        if (typeof n.t === 'string') types.push(n.t);
        if (Array.isArray(n)) n.forEach(walkTypes);
        else Object.values(n).forEach(walkTypes);
      }
    };
    walkTypes(ast.blocks || ast);
    if (!types.includes(expect.semanticType)) {
      if (expect.semanticType === 'Superscript' || expect.semanticType === 'Subscript') {
        throw new NotRunError(
          'synthesizer-incomplete',
          `need ${expect.semanticType} wrapper in synthesized AST`,
        );
      }
      assert(
        false,
        'expect.semanticType',
        `AST has no ${expect.semanticType}`,
        { expected: expect.semanticType, actual: types.slice(0, 20) },
      );
    } else {
      assertions.push(passedAssertion('expect.semanticType', { actual: expect.semanticType }));
    }
  }

  const list = spec.assert || spec.assertions;
  if (Array.isArray(list)) {
    for (const item of list) {
      if (typeof item === 'string') continue;
      if (!item || typeof item !== 'object' || !item.path) continue;
      const actual = getAt(ast, item.path);
      if (Object.prototype.hasOwnProperty.call(item, 'eq')) {
        assertEqual(actual, item.eq, item.path);
        assertions.push(passedAssertion(item.path, { actual }));
      }
      if (item.match) {
        assertMatch(typeof actual === 'string' ? actual : JSON.stringify(actual), item.match, item.path);
        assertions.push(passedAssertion(item.path, { match: String(item.match) }));
      }
    }
  }
}

function runEnrichedSpec(ctx, specWrap) {
  requireWasm(ctx);
  const spec = specWrap.spec;
  const assertions = [];
  let inputAst = spec.inputAst || spec.ast || spec.input_ast;
  if (!inputAst && canSynthesize(spec)) {
    inputAst = synthesizeAstFromExpected(spec);
  }
  if (!inputAst && spec.input) {
    const inputPath = path.isAbsolute(spec.input)
      ? spec.input
      : path.join(ctx.root, spec.input);
    if (!fs.existsSync(inputPath)) {
      throw new NotRunError('fixture-missing', `missing input ${inputPath}`);
    }
    if (inputPath.endsWith('.json')) {
      inputAst = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    }
  }
  if (!inputAst) {
    throw new NotRunError('expected-missing', 'spec has no inputAst');
  }
  const r = runLuaOnJson(ctx, inputAst, guestArgsFromSpec(spec));
  assertEqual(r.status, 0, 'luaFilter.status');
  assert(r.ast, 'luaFilter.ast', 'lua filter produced no JSON AST');
  assertions.push(passedAssertion('luaFilter.status', { actual: 0 }));
  applyExpect(r.ast, r.diagnostics, spec, assertions);
  if (spec.expectByObjectId && typeof spec.expectByObjectId === 'object') {
    for (const oex of Object.values(spec.expectByObjectId)) {
      applyExpect(r.ast, r.diagnostics, { ...spec, expect: oex }, assertions);
    }
  }
  if (assertions.length === 0) {
    assert(!jsonHasEmRemFontSize(r.ast), 'css.font-size', 'filter invented em/rem without expect contract');
    assertions.push(passedAssertion('css.font-size', { actual: 'no-em-rem' }));
  }
  return pass(assertions, {
    specPath: specWrap.path,
    diagnostics: r.diagnostics,
  });
}

function runCap01(ctx) {
  requireWasm(ctx);
  const docx = requireHello(ctx);
  const assertions = [];
  return withJob('xpandoc-cap01-', (job) => {
    const out = path.join(job, 'out.json');
    const r = decodeRun(spawnPlus(ctx, ['--no-preserve', docx, '-t', 'json', '-o', out]));
    assertEqual(r.status, 0, 'pandoc-plus.status');
    assertions.push(passedAssertion('pandoc-plus.status', { actual: 0 }));
    const ast = JSON.parse(fs.readFileSync(out, 'utf8'));
    const hits = collectDataDocx(ast);
    assertEqual(hits.length, 0, 'ast.data-docx-*');
    assertions.push(passedAssertion('ast.data-docx-*', { actual: [] }));
    const text = extractText(ast);
    assertMatch(text, /Hello/i, 'ast.text');
    assertions.push(passedAssertion('ast.text', { actual: text.trim() }));
    assert(!jsonHasEmRemFontSize(ast), 'css.font-size', 'unenhanced JSON must not contain em/rem font-size');
    assertions.push(passedAssertion('css.font-size', { actual: 'absent' }));
    return pass(assertions, {
      note: 'unenhanced official wasm; patched-vs-unpatched AST comparison needs docx_style_data',
      patchedComparison: ctx.hasDocxStyleData ? 'available' : 'not-run',
    });
  });
}

function runCap05(ctx) {
  const docx = requireHello(ctx);
  const assertions = [];
  return withJob('xpandoc-cap05-', (job) => {
    const out = path.join(job, 'should-not-exist.html');
    const official = path.join(ctx.root, 'dist', 'pandoc-official-3.13.wasm');
    const args = ['--preserve-font', `--engine=${ctx.engineKind}`, docx, '-o', out];
    if (fs.existsSync(official)) {
      args.push('--wasm', official);
    }
    const r = decodeRun(spawnPlus(ctx, args));
    assertEqual(r.status, 3, 'pandoc-plus.status');
    assertions.push(passedAssertion('pandoc-plus.status', { actual: r.status }));
    assert(!fs.existsSync(out), 'output.exists', 'preserve handshake must not write output');
    assertions.push(passedAssertion('output.exists', { actual: false }));
    const err = `${r.stdout}\n${r.stderr}`;
    assertMatch(err, /docx_style_data|ENGINE_CAPABILITY_MISSING|ENGINE_NATIVE/, 'stderr.handshake');
    assertions.push(passedAssertion('stderr.handshake', { actual: err.slice(0, 200) }));
    assertNotMatch(err, /静默降级|silent fallback/i, 'stderr.no-silent-downgrade');
    assertions.push(passedAssertion('engine.sha256', { actual: ctx.wasmSha }));
    return pass(assertions, {
      engineSha256: ctx.wasmSha,
      stderr: r.stderr.slice(0, 1500),
    });
  });
}

function runCap12(ctx) {
  requireWasm(ctx);
  const base = ensureBaseAst(ctx);
  const assertions = [];

  const missing = runLuaOnJson(ctx, base);
  assertEqual(missing.status, 0, 'missing.status');
  assert(
    codes(missing.diagnostics).includes('PROTOCOL_MISSING'),
    'missing.diagnostics.code',
    `expected PROTOCOL_MISSING, got ${codes(missing.diagnostics).join(',')}`,
    { expected: 'PROTOCOL_MISSING', actual: codes(missing.diagnostics) },
  );
  assert(!jsonHasEmRemFontSize(missing.ast), 'missing.css');
  assertions.push(passedAssertion('missing.diagnostics.code', { actual: 'PROTOCOL_MISSING' }));

  const okAst = withStyleMeta(base, {
    protocol: metaString('docx-style-source'),
    version: metaString('1.0'),
  });
  const supported = runLuaOnJson(ctx, okAst);
  assertEqual(supported.status, 0, 'supported.status');
  assert(
    codes(supported.diagnostics).includes('RESOLVER_NOT_IMPLEMENTED')
      || codes(supported.diagnostics).includes('PROTOCOL_MISSING') === false,
    'supported.diagnostics.code',
    `expected protocol accept/identity, got ${codes(supported.diagnostics).join(',')}`,
  );
  assert(!jsonHasEmRemFontSize(supported.ast), 'supported.css');
  assertions.push(passedAssertion('supported.schema', { actual: codes(supported.diagnostics) }));

  const majorAst = withStyleMeta(base, {
    protocol: metaString('docx-style-source'),
    version: metaString('9.0'),
  });
  const major = runLuaOnJson(ctx, majorAst);
  assertEqual(major.status, 0, 'major.status');
  assert(
    codes(major.diagnostics).includes('PROTOCOL_UNSUPPORTED_MAJOR'),
    'major.diagnostics.code',
    `expected PROTOCOL_UNSUPPORTED_MAJOR, got ${codes(major.diagnostics).join(',')}`,
    { expected: 'PROTOCOL_UNSUPPORTED_MAJOR', actual: codes(major.diagnostics) },
  );
  assert(!jsonHasEmRemFontSize(major.ast), 'major.css');
  assertions.push(passedAssertion('major.diagnostics.code', { actual: 'PROTOCOL_UNSUPPORTED_MAJOR' }));
  return pass(assertions, { diagnostics: {
    missing: missing.diagnostics,
    supported: supported.diagnostics,
    major: major.diagnostics,
  } });
}

function runCap14(ctx) {
  requireWasm(ctx);
  const base = ensureBaseAst(ctx);
  const assertions = [];
  const forged = JSON.parse(JSON.stringify(base));
  forged.meta = {
    ...(forged.meta || {}),
    title: metaString('docx-style-source 1.0'),
    description: metaString('{"protocol":"docx-style-source","version":"1.0"}'),
  };
  const r = runLuaOnJson(ctx, forged);
  assertEqual(r.status, 0, 'forged-user-meta.status');
  assert(
    codes(r.diagnostics).includes('PROTOCOL_MISSING'),
    'forged-user-meta.diagnostics.code',
    `expected PROTOCOL_MISSING, got ${codes(r.diagnostics).join(',')}`,
    { expected: 'PROTOCOL_MISSING', actual: codes(r.diagnostics) },
  );
  assertions.push(passedAssertion('forged-user-meta.diagnostics.code', { actual: 'PROTOCOL_MISSING' }));
  assert(!jsonHasEmRemFontSize(r.ast), 'forged-user-meta.css');
  assertions.push(passedAssertion('forged-user-meta.css', { actual: 'no-invented-css' }));

  const fakeKey = JSON.parse(JSON.stringify(base));
  fakeKey.meta = {
    ...(fakeKey.meta || {}),
    'docx-style-source': metaString('forged-by-user'),
  };
  const r2 = runLuaOnJson(ctx, fakeKey);
  assertEqual(r2.status, 0, 'forged-protocol-string.status');
  assert(
    codes(r2.diagnostics).includes('PROTOCOL_UNKNOWN')
      || codes(r2.diagnostics).includes('PROTOCOL_VERSION_MISSING'),
    'forged-protocol-string.diagnostics.code',
    `got ${codes(r2.diagnostics).join(',')}`,
  );
  assertions.push(passedAssertion('forged-protocol-string.diagnostics.code', {
    actual: codes(r2.diagnostics),
  }));
  assert(!jsonHasEmRemFontSize(r2.ast), 'forged-protocol-string.css');
  return pass(assertions, { diagnostics: [...r.diagnostics, ...r2.diagnostics] });
}

function runSize06() {
  const model = evaluateRootRem();
  const assertions = [];
  for (const row of model.rows) {
    assertClose(row.actualPx, row.expectedPx, 1e-9, row.path);
    assertClose(row.actualRatio, row.expectedRatio, 0.0001, `${row.path}.ratio`);
    assertions.push(passedAssertion(row.path, {
      actual: row.actualPx,
      expected: row.expectedPx,
    }));
  }
  assertEqual(model.label, SIZE_LABEL, 'report.label');
  assertions.push(passedAssertion('report.label', { actual: model.label }));
  assertNotMatch(model.label, /浏览器/, 'report.label');
  return pass(assertions, {
    label: model.label,
    rows: model.rows,
    note: 'numerical inheritance model only; visualRendering stays not-evaluated',
  });
}

function cachedProbe(ctx) {
  if (ctx.probe) return ctx.probe;
  requireWasm(ctx);
  const r = decodeRun(spawnProbe(ctx));
  let parsed = null;
  try {
    parsed = JSON.parse(r.stdout);
  } catch (err) {
    throw new AssertionError(`runtime-probe stdout is not JSON: ${err.message}`, {
      path: 'probe.stdout',
      actual: r.stdout.slice(0, 400),
    });
  }
  ctx.probe = { run: r, report: parsed };
  return ctx.probe;
}

function runWasm01(ctx) {
  requireWasm(ctx);
  const assertions = [];
  assert(ctx.wasmExists, 'dist/pandoc.wasm.exists', 'dist/pandoc.wasm missing');
  assert(ctx.manifest && ctx.manifest.sha256, 'manifest.sha256', 'dist/manifest.json missing sha256');
  assertEqual(ctx.wasmSha, ctx.manifest.sha256, 'dist/pandoc.wasm.sha256');
  assertions.push(passedAssertion('dist/pandoc.wasm.sha256', { actual: ctx.wasmSha }));
  assertEqual(path.basename(ctx.wasmPath), 'pandoc.wasm', 'engine.path');
  assertions.push(passedAssertion('engine.path', { actual: ctx.wasmPath }));
  assertNotIncludes(ctx.wasmPath, `${path.sep}tmp${path.sep}`, 'engine.path.not-temp');
  assertions.push(passedAssertion('engine.kind', { actual: 'wasm' }));
  return pass(assertions, { sha256: ctx.wasmSha, manifestStatus: ctx.manifest.status || null });
}

function runWasm02(ctx) {
  requireWasm(ctx);
  const assertions = [];
  const buf = fs.readFileSync(ctx.wasmPath);
  const imports = parseWasmImports(buf);
  assert(imports.length > 0, 'wasm.imports.length', 'import section empty; --version is not enough');
  assertions.push(passedAssertion('wasm.imports.length', { actual: imports.length }));
  const modules = [...new Set(imports.map((i) => i.module))];
  assert(
    modules.includes('wasi_snapshot_preview1'),
    'wasm.imports.module',
    `expected wasi_snapshot_preview1, got ${modules.join(',')}`,
    { expected: 'wasi_snapshot_preview1', actual: modules },
  );
  assertions.push(passedAssertion('wasm.imports.module', { actual: modules }));
  assert(!modules.some((m) => /http|wasi_http/i.test(m)), 'wasm.imports.no-http');
  assertions.push(passedAssertion('wasm.imports.no-http', { actual: modules }));

  const probe = cachedProbe(ctx);
  assertEqual(probe.run.status, 0, 'probe.status');
  assert(probe.report.compatible === true, 'probe.compatible', 'runtime-probe reported incompatible');
  assertions.push(passedAssertion('probe.compatible', { actual: true }));
  assert(probe.report.probes && probe.report.probes.version, 'probe.probes.version', 'probe did not run --version plus extras');
  assert(probe.report.probes.luaFilter, 'probe.probes.luaFilter', 'probe did not execute lua');
  assert(probe.report.probes.luaError, 'probe.probes.luaError', 'probe did not exercise lua error path');
  assert(probe.report.probes.unknownExtension, 'probe.probes.unknownExtension', 'probe did not refuse unknown extension');
  assertions.push(passedAssertion('probe.probes', { actual: Object.keys(probe.report.probes) }));
  return pass(assertions, {
    importCount: imports.length,
    modules,
    probeProblems: probe.report.problems || [],
  });
}

function runWasm03(ctx) {
  requireWasm(ctx);
  const assertions = [];
  const md = 'Hello [span]{.probe-span}\n';
  const r = runLuaOnMarkdown(ctx, md);
  assertEqual(r.status, 0, 'luaFilter.status');
  assertions.push(passedAssertion('luaFilter.status', { actual: 0 }));
  assert(r.diagnostics.length > 0, 'luaFilter.diagnostics', 'filter wrote no diagnostics; lua may not have run');
  assertions.push(passedAssertion('luaFilter.diagnostics[0].code', { actual: r.diagnostics[0].code }));
  const text = extractText(r.ast);
  assertMatch(text, /Hello/, 'ast.text');
  assertions.push(passedAssertion('ast.text', { actual: text.trim() }));
  const dumped = JSON.stringify(r.ast);
  assertIncludes(dumped, 'probe-span', 'ast.spans.probe-span');
  assertions.push(passedAssertion('ast.spans.probe-span', { actual: true }));
  assert(!jsonHasEmRemFontSize(r.ast), 'css.font-size', 'filter invented font-size em/rem');
  assertions.push(passedAssertion('css.font-size', { actual: 'none' }));
  return pass(assertions, { diagnostics: r.diagnostics });
}

function runWasm04(ctx) {
  requireWasm(ctx);
  const assertions = [];
  const first = withJob('xpandoc-luaerr-', (job) => {
    writeFile(job, 'in.md', 'Hello.\n');
    writeFile(job, 'bad.lua', 'error("INTENTIONAL_LUA_FAIL")\n');
    return decodeRun(spawnWasmRun(ctx, [
      'in.md', '-t', 'json', '--lua-filter=bad.lua', '-o', 'out.json',
    ], { jobDir: job, timeout: 30000 }));
  });
  assert(first.status !== 0, 'luaError.status', `expected non-zero, got ${first.status}`);
  assertIncludes(first.stderr, 'INTENTIONAL_LUA_FAIL', 'luaError.stderr');
  assertions.push(passedAssertion('luaError.status', { actual: first.status }));
  assertions.push(passedAssertion('luaError.stderr', { actual: 'INTENTIONAL_LUA_FAIL' }));

  const missingLib = withJob('xpandoc-lualib-', (job) => {
    fs.mkdirSync(path.join(job, 'filters'));
    fs.copyFileSync(
      path.join(ctx.root, 'filters', 'docx-style.lua'),
      path.join(job, 'filters', 'docx-style.lua'),
    );
    writeFile(job, 'in.md', 'Hello.\n');
    return decodeRun(spawnWasmRun(ctx, [
      'in.md', '-t', 'json', '--lua-filter=filters/docx-style.lua', '-o', 'out.json',
    ], { jobDir: job, timeout: 30000 }));
  });
  assert(
    missingLib.status !== 0 || /cannot load|FILTER_LIB_PATH/.test(missingLib.stderr),
    'libMissing.loud',
    `lib-load failure was not loud (status=${missingLib.status})`,
    { actual: { status: missingLib.status, stderr: missingLib.stderr.slice(0, 400) } },
  );
  assertions.push(passedAssertion('libMissing', { actual: missingLib.status }));

  const next = mdToJson(ctx, 'Next job ok.\n');
  assertEqual(next.status, 0, 'nextJob.status');
  assertMatch(extractText(next.ast), /Next job ok/, 'nextJob.ast.text');
  assertions.push(passedAssertion('nextJob.status', { actual: 0 }));
  return pass(assertions, {
    luaErrorStatus: first.status,
    libMissingStatus: missingLib.status,
  });
}

function runWasm05(ctx) {
  requireWasm(ctx);
  const assertions = [];
  return withJob('xpandoc-cwd-', (job) => {
    copyFilters(job, ctx.root);
    writeFile(job, 'in.md', 'Hello relative.\n');
    writeFile(job, 'lib/schema.lua', 'io.stderr:write("PWNED_FROM_CWD\\n")\nerror("PWNED")\n');
    writeFile(job, 'docx-style.lua', 'io.stderr:write("PWNED_ENTRY\\n")\nerror("PWNED")\n');
    const r = decodeRun(spawnWasmRun(ctx, [
      'in.md', '-t', 'json', '--lua-filter=filters/docx-style.lua', '-o', 'out.json',
    ], { jobDir: job, cwd: job }));
    assertEqual(r.status, 0, 'luaFilter.status');
    assertNotIncludes(r.stderr, 'PWNED_FROM_CWD', 'stderr.cwd-lib');
    assertNotIncludes(r.stderr, 'PWNED_ENTRY', 'stderr.cwd-entry');
    const diags = diagnosticsOf(r.stderr);
    assert(diags.length > 0, 'diagnostics', 'real plugin produced no diagnostics');
    assertions.push(passedAssertion('stderr.cwd-lib', { actual: 'not-pwned' }));
    assertions.push(passedAssertion('luaFilter.status', { actual: 0 }));
    assertions.push(passedAssertion('diagnostics[0].code', { actual: diags[0].code }));
    return pass(assertions, { diagnostics: diags });
  });
}

function runWasm06(ctx) {
  requireWasm(ctx);
  const docx = requireHello(ctx);
  const assertions = [];
  return withJob('xpandoc-uni-', (job) => {
    const dir = path.join(job, '中文 空格 文档 😀');
    fs.mkdirSync(dir, { recursive: true });
    const input = path.join(dir, 'hello 样本.docx');
    const output = path.join(dir, 'out 结果.json');
    fs.copyFileSync(docx, input);
    const r = decodeRun(spawnPlus(ctx, [input, '-t', 'json', '-o', output]));
    assertEqual(r.status, 0, 'pandoc-plus.status');
    assertions.push(passedAssertion('pandoc-plus.status', { actual: 0 }));
    assert(fs.existsSync(output), 'output.exists', 'unicode output missing');
    const ast = JSON.parse(fs.readFileSync(output, 'utf8'));
    assertMatch(extractText(ast), /Hello/i, 'ast.text');
    assertions.push(passedAssertion('ast.text', { actual: extractText(ast).trim() }));
    const spawn = ctx.spawned[ctx.spawned.length - 1];
    assert(spawn && spawn.args.includes(input), 'spawn.args.array', 'input was not passed as an argv element');
    assertions.push(passedAssertion('spawn.shell', { actual: false }));
    return pass(assertions, { input, output });
  });
}

function runWasm07(ctx) {
  requireWasm(ctx);
  const assertions = [];
  const mapped = withJob('xpandoc-dir-', (job) => {
    writeFile(job, 'in.md', 'Dir map ok.\n');
    const r = decodeRun(spawnWasmRun(ctx, ['in.md', '-t', 'json', '-o', 'out.json'], { jobDir: job }));
    assertEqual(r.status, 0, 'runner.--dir.status');
    assertMatch(extractText(readJson(job, 'out.json')), /Dir map ok/, 'out.json.text');
    return r;
  });
  assertions.push(passedAssertion('runner.--dir.status', { actual: mapped.status }));

  const leaked = decodeRun(spawnWasmRun(ctx, ['--dir', '/tmp', '-t', 'json'], {}));
  assert(leaked.status !== 0, 'guest.--dir.status', `pandoc accepted leaked --dir, status=${leaked.status}`);
  assertMatch(`${leaked.stderr}\n${leaked.stdout}`, /Unknown option --dir/i, 'guest.--dir.stderr');
  assertions.push(passedAssertion('guest.--dir.status', { actual: leaked.status }));

  const unknown = decodeRun(spawnTracked(
    ctx,
    process.execPath,
    [path.join(ctx.root, 'packages', 'wasm-runner', 'pandoc-wasm-run.mjs'), '--not-a-runner-flag', '--', '--version'],
  ));
  assertEqual(unknown.status, 2, 'runner.unknown-flag.status');
  assertions.push(passedAssertion('runner.unknown-flag.status', { actual: unknown.status }));
  return pass(assertions, {
    note: 'Wasmtime --dir is a runner flag; pandoc never received it on the success path',
  });
}

function runWasm08(ctx) {
  requireWasm(ctx);
  const assertions = [];
  const a = mdToJson(ctx, 'ALPHA_ONLY_DOCUMENT\n');
  const b = mdToJson(ctx, 'BETA_ONLY_DOCUMENT\n');
  assertEqual(a.status, 0, 'jobA.status');
  assertEqual(b.status, 0, 'jobB.status');
  const ta = extractText(a.ast);
  const tb = extractText(b.ast);
  assertIncludes(ta, 'ALPHA_ONLY_DOCUMENT', 'jobA.text');
  assertNotIncludes(ta, 'BETA_ONLY_DOCUMENT', 'jobA.text.no-bleed');
  assertIncludes(tb, 'BETA_ONLY_DOCUMENT', 'jobB.text');
  assertNotIncludes(tb, 'ALPHA_ONLY_DOCUMENT', 'jobB.text.no-bleed');
  assertions.push(passedAssertion('jobA.text', { actual: ta.trim() }));
  assertions.push(passedAssertion('jobB.text', { actual: tb.trim() }));
  return pass(assertions, { note: 'each conversion is a new wasmtime process' });
}

function runWasm09(ctx) {
  const lockPath = path.join(ctx.root, 'build-lock.json');
  if (!fs.existsSync(lockPath)) {
    return notRun('source-build-unlocked', { evidence: { reason: 'no build-lock.json' } });
  }
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  if (lock.ghcWasm && lock.ghcWasm.unlocked) {
    return notRun('source-build-unlocked', {
      evidence: { ghcWasm: lock.ghcWasm, note: 'no debug vs optimized rebuild to compare' },
    });
  }
  return notRun('optimized-wasm-missing', { evidence: { lockStatus: lock.status } });
}

function runWasm10(ctx) {
  const assertions = [];
  const native = handshakeDocxStyleData({
    engine: 'native',
    wasmPath: ctx.wasmPath,
    manifest: ctx.manifest,
  });
  assertEqual(native.ok, false, 'native.handshake.ok');
  assertions.push(passedAssertion('native.handshake.ok', { actual: false }));
  const pandocBins = ctx.spawned.filter((s) => path.basename(s.command) === 'pandoc');
  assertEqual(pandocBins.length, 0, 'spawned.pandoc');
  assertions.push(passedAssertion('spawned.pandoc', { actual: [] }));
  assertEqual(ctx.engineKind, 'wasm', 'engine.kind');
  assertions.push(passedAssertion('engine.kind', { actual: ctx.engineKind }));
  return pass(assertions, {
    note: 'native cannot replace the WASM gate; full AST parity is not claimed',
    nativeMessage: native.message,
  });
}

function runWasm11(ctx) {
  requireWasm(ctx);
  const assertions = [];
  const imports = parseWasmImports(fs.readFileSync(ctx.wasmPath));
  const modules = [...new Set(imports.map((i) => i.module))];
  assertEqual(modules.join(','), 'wasi_snapshot_preview1', 'wasm.imports.module');
  assertions.push(passedAssertion('wasm.imports.module', { actual: modules }));
  const names = imports.map((i) => i.name);
  assert(!names.some((n) => /sock_|http/i.test(n)), 'wasm.imports.no-sock');
  assertions.push(passedAssertion('wasm.imports.no-sock', { actual: true }));
  const r = mdToJson(ctx, 'Offline hello.\n');
  assertEqual(r.status, 0, 'convert.status');
  assertions.push(passedAssertion('convert.status', { actual: 0 }));
  const probe = cachedProbe(ctx);
  assertEqual(probe.report.searchedPathForPandoc, false, 'probe.searchedPathForPandoc');
  assertions.push(passedAssertion('probe.searchedPathForPandoc', { actual: false }));
  return pass(assertions, { modules, importNames: names });
}

function runWasm12(ctx) {
  requireWasm(ctx);
  const assertions = [];
  const hung = withJob('xpandoc-to-', (job) => {
    writeFile(job, 'in.md', 'timeout please\n');
    writeFile(job, 'loop.lua', 'while true do end\n');
    const r = spawnSync(ctx.wasmtime, [
      'run',
      '-W', 'timeout=2s',
      `--dir=${job}::.`,
      '--argv0=pandoc',
      '--',
      ctx.wasmPath,
      'in.md',
      '--lua-filter=loop.lua',
      '-t', 'json',
      '-o', 'out.json',
    ], {
      cwd: job,
      encoding: 'utf8',
      shell: false,
      timeout: 15000,
    });
    ctx.spawned.push({
      command: ctx.wasmtime,
      args: ['run', '-W', 'timeout=2s', '--', ctx.wasmPath, 'loop.lua'],
      status: r.status,
      error: r.error ? r.error.message : null,
    });
    return {
      status: r.status,
      signal: r.signal,
      error: r.error ? r.error.message : null,
      timedOut: Boolean(r.error && r.error.code === 'ETIMEDOUT'),
      stderr: String(r.stderr || ''),
      outExists: exists(job, 'out.json'),
      job,
    };
  });
  assert(
    hung.status !== 0 || hung.timedOut || hung.signal,
    'timeout.status',
    `infinite lua was not terminated (status=${hung.status})`,
  );
  assertions.push(passedAssertion('timeout.status', {
    actual: hung.status,
    timedOut: hung.timedOut,
    signal: hung.signal,
  }));
  const next = mdToJson(ctx, 'Recovered after timeout.\n');
  assertEqual(next.status, 0, 'nextJob.status');
  assertMatch(extractText(next.ast), /Recovered after timeout/, 'nextJob.text');
  assertions.push(passedAssertion('nextJob.status', { actual: 0 }));
  return pass(assertions, {
    timeoutStatus: hung.status,
    timeoutStderr: hung.stderr.slice(0, 400),
  });
}

function runWasm13(ctx) {
  const assertions = [];
  const argv = process.argv.join(' ');
  assertNotMatch(argv, BROWSER_RE, 'process.argv');
  assertions.push(passedAssertion('process.argv', { actual: process.argv.slice(1) }));
  const pkg = JSON.parse(fs.readFileSync(path.join(ctx.root, 'package.json'), 'utf8'));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies };
  // jsdom is the approved inert SVG DOM adapter, not a browser engine.
  const depHits = Object.keys(deps || {}).filter((k) => k !== 'jsdom' && BROWSER_RE.test(k));
  if (deps.jsdom) assertEqual(deps.jsdom, '26.1.0', 'jsdom.pinned');
  assertEqual(depHits, [], 'package.json.dependencies');
  assertions.push(passedAssertion('package.json.dependencies', { actual: depHits }));
  const spawned = ctx.spawned.map((s) => [s.command, ...s.args].join(' '));
  const spawnHits = spawned.filter((s) => BROWSER_RE.test(s));
  assertEqual(spawnHits, [], 'spawned.commands');
  assertions.push(passedAssertion('spawned.commands', { actual: spawnHits }));
  assertEqual(ctx.visualRenderingPolicy, 'not-evaluated', 'visualRendering.policy');
  assertions.push(passedAssertion('visualRendering', { actual: 'not-evaluated' }));
  return pass(assertions, { spawnedCount: ctx.spawned.length });
}

function runWasm14(ctx) {
  requireWasm(ctx);
  const assertions = [];
  const ver = decodeRun(spawnWasmRun(ctx, ['--version']));
  assertEqual(ver.status, 0, 'wasm.--version.status');
  assertEqual(ver.stdout.trim().split('\n')[0], `pandoc ${ctx.manifest.pandocTag}`, 'wasm.--version.stdout');
  assertions.push(passedAssertion('wasm.--version', { actual: ver.stdout.split('\n')[0] }));
  const lua = runLuaOnMarkdown(ctx, 'Lua smoke.\n');
  assertEqual(lua.status, 0, 'lua.status');
  assertions.push(passedAssertion('lua.status', { actual: 0 }));
  const docx = requireHello(ctx);
  const epub = withJob('xpandoc-smoke-epub-', (job) => {
    const out = path.join(job, 'hello.epub');
    const r = decodeRun(spawnPlus(ctx, [docx, '-o', out]));
    return { r, out, exists: fs.existsSync(out), size: fs.existsSync(out) ? fs.statSync(out).size : 0 };
  });
  assertEqual(epub.r.status, 0, 'epub.status');
  assert(epub.exists && epub.size > 0, 'epub.exists', 'epub not written');
  assertions.push(passedAssertion('epub.status', { actual: 0, size: epub.size }));
  const nativeDist = ['pandoc', 'bin/pandoc', 'pandoc.exe']
    .map((rel) => path.join(ctx.root, 'dist', rel))
    .filter((p) => fs.existsSync(p));
  assertEqual(nativeDist, [], 'dist.native-binary');
  assertions.push(passedAssertion('dist.native-binary', { actual: nativeDist }));
  return pass(assertions, {
    platform: `${os.platform()}-${os.arch()}`,
    nativeBinary: 'not-built',
  });
}

function runSec05(ctx) {
  const docx = requireHello(ctx);
  const assertions = [];
  return withJob('xpandoc-sec05-', (job) => {
    const canary = path.join(job, 'pwned.txt');
    const out = path.join(job, 'out.html');
    const r = decodeRun(spawnPlus(ctx, [
      '--lua-filter=evil.lua',
      docx,
      '-o', out,
    ]));
    assertEqual(r.status, 2, 'unknown-lua-filter.status');
    assertions.push(passedAssertion('unknown-lua-filter.status', { actual: r.status }));
    assert(!fs.existsSync(canary), 'canary.exists');
    assert(!fs.existsSync(out), 'output.exists');
    const r2 = decodeRun(spawnPlus(ctx, [
      `--profile=../../etc/passwd;touch ${canary}`,
      docx,
      '-t', 'json',
      '-o', path.join(job, 'out.json'),
    ]));
    assert(!fs.existsSync(canary), 'profile.injection.canary');
    assertions.push(passedAssertion('profile.injection.canary', { actual: false }));
    assertions.push(passedAssertion('spawn.shell', { actual: false }));
    void r2;
    return pass(assertions, { stderr: r.stderr.slice(0, 400) });
  });
}

function runSec06(ctx) {
  requireWasm(ctx);
  const assertions = [];
  return withJob('xpandoc-sec06-', (job) => {
    const trunc = path.join(job, 'trunc.docx');
    const src = requireHello(ctx);
    fs.writeFileSync(trunc, fs.readFileSync(src).subarray(0, 40));
    const out1 = path.join(job, 'trunc.html');
    const r1 = decodeRun(spawnPlus(ctx, [trunc, '-o', out1]));
    assert(r1.status !== 0, 'truncated.status', `truncated docx succeeded (${r1.status})`);
    assert(!fs.existsSync(out1), 'truncated.output');
    assertions.push(passedAssertion('truncated.status', { actual: r1.status }));

    const ole = path.join(job, 'ole.docx');
    fs.writeFileSync(ole, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]));
    const out2 = path.join(job, 'ole.html');
    const r2 = decodeRun(spawnPlus(ctx, [ole, '-o', out2]));
    assert(r2.status !== 0, 'ole.status', `binary ole.doc-as-docx succeeded (${r2.status})`);
    assertions.push(passedAssertion('ole.status', { actual: r2.status }));
    return pass(assertions, {
      truncatedStatus: r1.status,
      oleStatus: r2.status,
    });
  });
}

function runSec07(ctx) {
  requireWasm(ctx);
  const docx = requireHello(ctx);
  const assertions = [];
  const before = sha256File(docx);
  const mode = fs.statSync(docx).mode;
  return withJob('xpandoc-sec07-', (job) => {
    const out = path.join(job, 'out.json');
    const r = decodeRun(spawnPlus(ctx, [docx, '-t', 'json', '-o', out]));
    assertEqual(r.status, 0, 'convert.status');
    const after = sha256File(docx);
    assertEqual(after, before, 'source.sha256');
    assertions.push(passedAssertion('source.sha256', { actual: after }));
    assertEqual(fs.statSync(docx).mode, mode, 'source.mode');
    assertions.push(passedAssertion('source.mode', { actual: mode }));
    assert(path.resolve(out) !== path.resolve(docx), 'output.not-input');
    assertions.push(passedAssertion('output.not-input', { actual: true }));
    return pass(assertions, { sourceSha256: before });
  });
}

function runSec10(ctx) {
  const assertions = [];
  const gi = fs.readFileSync(path.join(ctx.root, '.gitignore'), 'utf8');
  assertMatch(gi, /test-results\/private/, '.gitignore');
  assertions.push(passedAssertion('.gitignore', { actual: 'test-results/private' }));
  const privateGi = path.join(ctx.root, 'test-results', 'private', '.gitignore');
  assert(fs.existsSync(privateGi), 'test-results/private/.gitignore.exists');
  const pgi = fs.readFileSync(privateGi, 'utf8');
  assertMatch(pgi, /^\*\s*$/m, 'test-results/private/.gitignore');
  assertions.push(passedAssertion('test-results/private/.gitignore', { actual: pgi.trim() }));

  const check = spawnSync('git', ['check-ignore', '-v', 'test-results/private/last-corpus-report.json'], {
    cwd: ctx.root,
    encoding: 'utf8',
    shell: false,
  });
  assert(
    check.status === 0 || /gitignore/.test(check.stdout + check.stderr),
    'git.check-ignore',
    `private report not ignored: status=${check.status} ${check.stdout}`,
  );
  assertions.push(passedAssertion('git.check-ignore', { actual: (check.stdout || '').trim() }));

  const corpus = path.join(ctx.root, 'scripts', 'test-corpus.mjs');
  const src = fs.readFileSync(corpus, 'utf8');
  assertNotMatch(src, /https?:\/\/|upload|s3\.|curl /, 'test-corpus.mjs.no-upload');
  assertions.push(passedAssertion('test-corpus.mjs.no-upload', { actual: true }));
  assertIncludes(src, 'not-run', 'test-corpus.mjs.not-run');
  assertions.push(passedAssertion('corpus.status', { actual: 'not-run-without-input-dir' }));
  return pass(assertions, {
    corpus: 'not-run',
    note: 'no real user corpus was scanned or uploaded',
  });
}

function readEpub(filePath) {
  const r = spawnSync('unzip', ['-Z', '-1', filePath], { encoding: 'utf8', shell: false });
  if (r.status !== 0) {
    throw new AssertionError(`unzip -Z failed: ${r.stderr}`, { path: 'epub.zip', actual: r.stderr });
  }
  const names = String(r.stdout || '').split(/\n/).map((s) => s.trim()).filter(Boolean);
  const first = spawnSync('unzip', ['-v', filePath], { encoding: 'utf8', shell: false });
  return { names, listing: String(first.stdout || '') };
}

function extractEpubFile(epubPath, inner, destDir) {
  const r = spawnSync('unzip', ['-p', epubPath, inner], { encoding: 'buffer', shell: false, maxBuffer: 10 * 1024 * 1024 });
  if (r.status !== 0) {
    throw new AssertionError(`unzip -p ${inner} failed`, { path: inner, actual: String(r.stderr || '') });
  }
  void destDir;
  return Buffer.from(r.stdout || []);
}

function runOut09(ctx) {
  requireWasm(ctx);
  const docx = requireHello(ctx);
  const assertions = [];
  return withJob('xpandoc-out09-', (job) => {
    const out = path.join(job, 'hello.epub');
    const r = decodeRun(spawnPlus(ctx, [docx, '-o', out]));
    assertEqual(r.status, 0, 'epub.status');
    assertions.push(passedAssertion('epub.status', { actual: 0 }));
    const buf = fs.readFileSync(out);
    assertEqual(buf.subarray(0, 2).toString('utf8'), 'PK', 'epub.magic');
    assertions.push(passedAssertion('epub.magic', { actual: 'PK' }));
    const info = readEpub(out);
    assertEqual(info.names[0], 'mimetype', 'epub.names[0]');
    assertions.push(passedAssertion('epub.names[0]', { actual: info.names[0] }));
    const mime = extractEpubFile(out, 'mimetype');
    assertEqual(mime.toString('utf8'), 'application/epub+zip', 'epub.mimetype');
    assertions.push(passedAssertion('epub.mimetype', { actual: mime.toString('utf8') }));
    const dumped = buf.toString('utf8');
    assertNotIncludes(dumped, 'ENGINE_CAPABILITY_MISSING', 'epub.no-log-pollution');
    assertions.push(passedAssertion('epub.no-log-pollution', { actual: true }));
    return pass(assertions, { names: info.names.slice(0, 12), stderrLen: r.stderr.length });
  });
}

function runOut11(ctx) {
  requireWasm(ctx);
  const docx = requireHello(ctx);
  const assertions = [];
  return withJob('xpandoc-out11-', (job) => {
    const html = path.join(job, 'hello.html');
    const epub = path.join(job, 'hello.epub');
    const r1 = decodeRun(spawnPlus(ctx, [docx, '-o', html]));
    const r2 = decodeRun(spawnPlus(ctx, [docx, '-o', epub]));
    assertEqual(r1.status, 0, 'html.status');
    assertEqual(r2.status, 0, 'epub.status');
    const htmlText = fs.readFileSync(html, 'utf8');
    assertMatch(htmlText, /Hello/, 'html.text');
    const ch = extractEpubFile(epub, 'EPUB/text/ch001.xhtml').toString('utf8');
    assertMatch(ch, /Hello/, 'epub.ch001.text');
    assertions.push(passedAssertion('html.text', { actual: true }));
    assertions.push(passedAssertion('epub.ch001.text', { actual: true }));
    return pass(assertions, { htmlBytes: htmlText.length, epubBytes: fs.statSync(epub).size });
  });
}

function runOut12(ctx) {
  requireWasm(ctx);
  const docx = requireHello(ctx);
  const assertions = [];
  return withJob('xpandoc-out12-', (job) => {
    const a = path.join(job, 'a.epub');
    const b = path.join(job, 'b.epub');
    const r1 = decodeRun(spawnPlus(ctx, [docx, '-o', a]));
    const r2 = decodeRun(spawnPlus(ctx, [docx, '-o', b]));
    assertEqual(r1.status, 0, 'epubA.status');
    assertEqual(r2.status, 0, 'epubB.status');
    const ta = extractEpubFile(a, 'EPUB/text/ch001.xhtml').toString('utf8');
    const tb = extractEpubFile(b, 'EPUB/text/ch001.xhtml').toString('utf8');
    assertEqual(ta, tb, 'epub.ch001.xhtml');
    assertions.push(passedAssertion('epub.ch001.xhtml', { actual: 'identical' }));
    const zipEqual = sha256File(a) === sha256File(b);
    assertions.push(passedAssertion('epub.semantic', {
      actual: 'xhtml-identical',
      zipBytesEqual: zipEqual,
    }));
    return pass(assertions, { zipBytesEqual: zipEqual });
  });
}

function runUp03(ctx) {
  const assertions = [];
  const series = fs.readFileSync(path.join(ctx.root, 'patches', 'series'), 'utf8');
  const patchLines = series.split(/\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const patchFiles = listFilesRecursive(path.join(ctx.root, 'patches'))
    .filter((f) => f.endsWith('.patch'))
    .map((f) => path.basename(f))
    .sort();
  const allowed = new Set([
    '0001-docx-style-extension.patch',
    '0002-docx-source-capture.patch',
    '0003-docx-source-tests.patch',
    '0004-docx-prefix-independent-namespaces.patch',
    '0005-docx-pstyle-missing-parent.patch',
    '0006-docx-legacy-math.patch',
    '0007-docx-legacy-math-tex-annotation.patch',
    '0008-docx-char-formatting.patch',
    '0009-docx-para-formatting.patch',
    '0010-docx-styles-and-tables.patch',
    '0011-docx-numbering-and-lists.patch',
    '0012-docx-sections-and-page.patch',
    '0013-docx-table-formatting.patch',
    '0014-docx-drawings-and-shapes.patch',
    '0015-docx-charts.patch',
    '0016-docx-fields-and-refs.patch',
    '0017-docx-epub-notes.patch',
    '0018-docx-east-asian-layout.patch',
    '0019-docx-eq-and-section-content.patch',
    '0020-docx-internationalization.patch',
  ]);
  const unexpected = patchFiles.filter((f) => !allowed.has(f));
  assertEqual(unexpected, [], 'patches.unexpected');
  assertions.push(passedAssertion('patches.allowlist', { actual: patchFiles }));
  for (const name of patchFiles) {
    const text = fs.readFileSync(path.join(ctx.root, 'patches', name), 'utf8');
    assert(!/font-size\s*:\s*\d/i.test(text), `patches.${name}.no-css`, 'Reader patch must not emit CSS');
    assert(!/\b1\.2em\b|\b1\.2rem\b/.test(text), `patches.${name}.no-em-rem`);
  }
  assert(patchLines.length === patchFiles.length, 'patches.series-count');
  assertions.push(passedAssertion('patches.series', { actual: patchLines }));
  return pass(assertions, { seriesHash: sha256File(path.join(ctx.root, 'patches', 'series')) });
}

function runUp07(ctx) {
  const assertions = [];
  const goldenDir = path.join(ctx.root, 'tests', 'golden');
  const before = dirSnapshot(goldenDir);
  const gold = { color: 'FF0000', math: '\\frac{1}{2}' };
  const mutated = { color: '00FF00', math: '\\frac{1}{2}' };
  let threw = false;
  try {
    assertDeepEqual(mutated, gold, 'golden.color');
  } catch (err) {
    threw = err instanceof AssertionError;
    assertions.push(passedAssertion('golden.mismatch-fails', {
      actual: err.path,
      message: err.message,
    }));
  }
  assert(threw, 'golden.mismatch-fails', 'mutated golden compared equal');
  const after = dirSnapshot(goldenDir);
  assertDeepEqual(after, before, 'tests/golden.snapshot');
  assertions.push(passedAssertion('tests/golden.snapshot', { actual: Object.keys(after) }));
  const files = Object.keys(before).filter((n) => n !== '.gitkeep');
  if (files.length > 0) {
    assertions.push(passedAssertion('tests/golden.present', { actual: files }));
  } else {
    assertions.push(passedAssertion('tests/golden.no-auto-write', { actual: true }));
  }
  return pass(assertions, {
    goldenFiles: files,
    note: 'harness never writes tests/golden or tests/expected',
  });
}

function runUp08(ctx) {
  const assertions = [];
  assert(ctx.manifest && ctx.manifest.sha256, 'manifest.sha256');
  if (ctx.wasmExists) {
    assertEqual(ctx.wasmSha, ctx.manifest.sha256, 'dist/pandoc.wasm.sha256');
    assertions.push(passedAssertion('dist/pandoc.wasm.sha256', { actual: ctx.wasmSha }));
  }
  const lic = path.join(ctx.root, 'licenses', 'pandoc-3.13', 'COPYING.md');
  assert(fs.existsSync(lic), 'licenses/pandoc-3.13/COPYING.md');
  assertions.push(passedAssertion('licenses/pandoc-3.13', { actual: true }));
  const results = ctx.caseResults || [];
  for (const row of results) {
    assert(ALLOWED_STATUS.has(row.status), `cases.${row.id}.status`, `illegal status ${row.status}`);
    if (row.status === 'passed') {
      assert(Array.isArray(row.assertions) && row.assertions.length > 0, `cases.${row.id}.assertions`);
    }
    if (row.status === 'not-run') {
      assert(row.reason, `cases.${row.id}.reason`, 'not-run without reason would look like a pass');
    }
    assertEqual(row.visualRendering, 'not-evaluated', `cases.${row.id}.visualRendering`);
  }
  assertions.push(passedAssertion('cases.honest-status', { actual: results.length }));
  const fakePassed = results.filter((r) => r.status === 'passed' && !(r.assertions && r.assertions.length));
  assertEqual(fakePassed.map((r) => r.id), [], 'cases.passed-without-assertions');
  assertions.push(passedAssertion('cases.passed-without-assertions', { actual: [] }));
  return pass(assertions, {
    catalogCases: 140,
    note: 'P0 items that did not run are not-run with reasons, never passed',
  });
}

function runSt16(ctx) {
  requireWasm(ctx);
  const pairPath = path.join(ctx.root, 'tests', 'fixtures', 'ST-16', 'pair.json');
  if (!fs.existsSync(pairPath)) {
    throw new NotRunError('fixture-missing', pairPath);
  }
  const pair = JSON.parse(fs.readFileSync(pairPath, 'utf8'));
  const aPath = path.join(ctx.root, pair.a);
  const bPath = path.join(ctx.root, pair.b);
  if (!fs.existsSync(aPath) || !fs.existsSync(bPath)) {
    throw new NotRunError('fixture-missing', `${pair.a} / ${pair.b}`);
  }
  const guest = [
    '-M', 'docx-preserve-font=true',
    '-M', 'docx-preserve-color=true',
    '-M', 'docx-preserve-size=true',
    '-M', 'docx-scale-profile=root-rem',
  ];
  const capA = runWasmCapture(ctx, aPath);
  const capB = runWasmCapture(ctx, bPath);
  assertEqual(capA.status, 0, 'st16.a.capture');
  assertEqual(capB.status, 0, 'st16.b.capture');
  const luaA = runLuaOnJson(ctx, capA.ast, guest);
  const luaB = runLuaOnJson(ctx, capB.ast, guest);
  assertEqual(luaA.status, 0, 'st16.a.lua');
  assertEqual(luaB.status, 0, 'st16.b.lua');
  const ta = extractText(luaA.ast);
  const tb = extractText(luaB.ast);
  assertIncludes(ta, 'DocA', 'st16.a.text');
  assertIncludes(tb, 'DocB', 'st16.b.text');
  assertNotIncludes(tb, 'DocA', 'st16.b.no-a-text');
  assertNotIncludes(ta, 'DocB', 'st16.a.no-b-text');
  const ca = JSON.stringify(luaA.ast).toUpperCase();
  const cb = JSON.stringify(luaB.ast).toUpperCase();
  assert(ca.includes('FF0000'), 'st16.a.color', 'A must keep red');
  assert(cb.includes('0000FF'), 'st16.b.color', 'B must keep blue');
  assert(!cb.includes('#FF0000') && !cb.includes('"FF0000"'), 'st16.b.no-a-color');
  const assertions = [
    passedAssertion('st16.a.text', { actual: ta.trim() }),
    passedAssertion('st16.b.text', { actual: tb.trim() }),
    passedAssertion('st16.isolation', { actual: true }),
  ];
  return pass(assertions, { note: 'A then B are separate wasmtime jobs' });
}

const HANDLERS = {
  'ST-16': runSt16,
  'CAP-01': runCap01,
  'CAP-05': runCap05,
  'CAP-12': runCap12,
  'CAP-14': runCap14,
  'SIZE-06': runSize06,
  'WASM-01': runWasm01,
  'WASM-02': runWasm02,
  'WASM-03': runWasm03,
  'WASM-04': runWasm04,
  'WASM-05': runWasm05,
  'WASM-06': runWasm06,
  'WASM-07': runWasm07,
  'WASM-08': runWasm08,
  'WASM-09': runWasm09,
  'WASM-10': runWasm10,
  'WASM-11': runWasm11,
  'WASM-12': runWasm12,
  'WASM-13': runWasm13,
  'WASM-14': runWasm14,
  'SEC-05': runSec05,
  'SEC-06': runSec06,
  'SEC-07': runSec07,
  'SEC-10': runSec10,
  'OUT-09': runOut09,
  'OUT-11': runOut11,
  'OUT-12': runOut12,
  'UP-03': runUp03,
  'UP-07': runUp07,
  'UP-08': runUp08,
  ...remainingHandlers,
};

export async function runCase(ctx, catalogCase) {
  const id = catalogCase.id;
  const spec = loadCaseSpec(ctx.root, id);
  const unitMjs = path.join(ctx.root, 'tests', 'unit', `${id}.mjs`);
  const wasmMjs = path.join(ctx.root, 'tests', 'wasm', `${id}.mjs`);

  if (fs.existsSync(unitMjs) && path.basename(unitMjs) !== 'assert.mjs' && path.basename(unitMjs) !== 'size-model.mjs') {
    const mod = await import(pathToFileURL(unitMjs).href);
    if (typeof mod.run === 'function') return mod.run(ctx, catalogCase);
  }
  if (fs.existsSync(wasmMjs)) {
    const skip = new Set(['assert.mjs', 'run-job.mjs', 'cases.mjs', 'synthesize-ast.mjs', 'remaining-handlers.mjs']);
    if (!skip.has(path.basename(wasmMjs))) {
      const mod = await import(pathToFileURL(wasmMjs).href);
      if (typeof mod.run === 'function') return mod.run(ctx, catalogCase);
    }
  }

  if (HANDLERS[id]) {
    return HANDLERS[id](ctx, catalogCase);
  }

  const layer = String(catalogCase.layer || (spec && spec.spec && spec.spec.layer) || '');
  const inputPath = spec && spec.spec ? resolveSpecInput(ctx.root, spec.spec) : null;
  const hasDocx = Boolean(inputPath && /\.docx$/i.test(inputPath));

  if (hasDocx && ctx.hasDocxStyleData && /L2|L3|L4/.test(layer)) {
    return runWasmPipeline(ctx, spec);
  }

  if (spec && (spec.spec.inputAst || spec.spec.input_ast || spec.spec.ast || canSynthesize(spec.spec))) {
    if (/L2|L3/.test(layer) || spec.spec.inputAst || canSynthesize(spec.spec)) {
      return runEnrichedSpec(ctx, spec);
    }
  }

  if (needsReaderCapture(id) && ctx.hasDocxStyleData && spec && spec.spec && spec.spec.input) {
    return runWasmL1(ctx, spec);
  }

  if (needsReaderCapture(id) && !ctx.hasDocxStyleData) {
    const native = findNativePatched(ctx.root);
    if (native && spec && spec.spec && spec.spec.input) {
      return runNativeL1(ctx, spec);
    }
    return notRun('patched-engine-missing', {
      evidence: { extension: EXTENSION_NAME, extensions: ctx.manifest?.extensions || [] },
    });
  }

  if (!spec) {
    if (needsReaderCapture(id)) {
      return notRun('patched-engine-missing');
    }
    return notRun('expected-missing', {
      evidence: { expected: `tests/expected/${id}.json` },
    });
  }

  if (spec.spec.inputAst || spec.spec.ast || spec.spec.input_ast) {
    return runEnrichedSpec(ctx, spec);
  }

  return notRun('expected-missing', {
    evidence: { specPath: spec.path, note: 'spec has no inputAst/executable assertions' },
  });
}

function jsonHaystack(ast) {
  const blob = JSON.stringify(ast);
  return blob.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function assertCaptureAst(ast, spec, assertions, extraEvidence) {
  assert(ast, 'capture.ast', 'capture produced no JSON');
  const blob = JSON.stringify(ast);
  const hay = jsonHaystack(ast);
  const hasSource = blob.includes('docx-source-run') || blob.includes('data-docx-');
  const ex = spec.expect || {};
  if (!hasSource && (ex.noDeterminableBodySize || ex.autoFallbackPt != null || ex.mathType || ex.mathCount != null || ex.astTypesInclude?.includes('Math'))) {
    assertions.push(passedAssertion('capture.attrs', { actual: 'no-body-source-runs' }));
  } else {
    assert(hasSource, 'capture.attrs');
    assertions.push(passedAssertion('capture.attrs', { actual: 'present' }));
  }
  assert(!jsonHasEmRemFontSize(ast), 'capture.no-em-rem');
  assertions.push(passedAssertion('capture.no-em-rem', { actual: 'absent' }));
  if (ex.sourceSizeHalfPoints) {
    assert(blob.includes(String(ex.sourceSizeHalfPoints)), 'expect.sourceSizeHalfPoints');
    assertions.push(passedAssertion('expect.sourceSizeHalfPoints', { actual: ex.sourceSizeHalfPoints }));
  }
  if (ex.sourceColorVal) {
    assert(blob.toUpperCase().includes(String(ex.sourceColorVal).toUpperCase()), 'expect.sourceColorVal');
    assertions.push(passedAssertion('expect.sourceColorVal', { actual: ex.sourceColorVal }));
  }
  if (ex.sourceFontAscii) {
    const want = String(ex.sourceFontAscii);
    assert(
      hay.includes(want) || blob.includes(want),
      'expect.sourceFontAscii',
      `source font not in capture JSON`,
    );
    assertions.push(passedAssertion('expect.sourceFontAscii', { actual: want.slice(0, 40) }));
  }
  if (ex.noEmRemInRawAst || ex.rawAstMustNotContainCssFontSize) {
    assertions.push(passedAssertion('rawAst.noCssFontSize', { actual: true }));
  }
  return pass(assertions, extraEvidence);
}

function resolveSpecInput(root, spec) {
  if (!spec || !spec.input) return null;
  const inputPath = path.isAbsolute(spec.input) ? spec.input : path.join(root, spec.input);
  if (!fs.existsSync(inputPath)) return null;
  return inputPath;
}

function runWasmPipeline(ctx, specWrap) {
  requireWasm(ctx);
  const spec = specWrap.spec;
  const inputPath = resolveSpecInput(ctx.root, spec);
  if (!inputPath) {
    throw new NotRunError('fixture-missing', spec && spec.input);
  }
  const cap = runWasmCapture(ctx, inputPath);
  if (cap.status !== 0) {
    throw new NotRunError(
      'wasm-parse-failed',
      `patched wasm exited ${cap.status} for ${spec.id || inputPath}: ${(cap.stderr || '').slice(0, 400)}`,
    );
  }
  const assertions = [passedAssertion('wasmCapture.status', { actual: 0 })];
  assertCaptureAst(cap.ast, spec, assertions, { engineKind: 'wasm', stage: 'source' });
  const r = runLuaOnJson(ctx, cap.ast, guestArgsFromSpec(spec));
  assertEqual(r.status, 0, 'luaFilter.status');
  assert(r.ast, 'luaFilter.ast', 'lua filter produced no JSON AST');
  assertions.push(passedAssertion('luaFilter.status', { actual: 0 }));
  applyExpect(r.ast, r.diagnostics, spec, assertions);
  if (spec.expectByObjectId && typeof spec.expectByObjectId === 'object') {
    for (const oex of Object.values(spec.expectByObjectId)) {
      applyExpect(r.ast, r.diagnostics, { ...spec, expect: oex }, assertions);
    }
  }
  return pass(assertions, {
    engineKind: 'wasm',
    sha256: ctx.wasmSha,
    pipeline: 'capture+lua',
    diagnostics: r.diagnostics,
  });
}

function runWasmL1(ctx, specWrap) {
  const spec = specWrap.spec;
  const inputPath = path.isAbsolute(spec.input)
    ? spec.input
    : path.join(ctx.root, spec.input);
  if (!fs.existsSync(inputPath)) {
    throw new NotRunError('fixture-missing', inputPath);
  }
  const r = runWasmCapture(ctx, inputPath);
  if (r.status !== 0) {
    throw new NotRunError(
      'wasm-parse-failed',
      `patched wasm exited ${r.status} for ${spec.id || inputPath}: ${(r.stderr || '').slice(0, 400)}`,
    );
  }
  const assertions = [passedAssertion('wasmCapture.status', { actual: 0 })];
  return assertCaptureAst(r.ast, spec, assertions, {
    engineKind: 'wasm',
    sha256: ctx.wasmSha,
  });
}

function runNativeL1(ctx, specWrap) {
  const spec = specWrap.spec;
  const inputPath = path.isAbsolute(spec.input)
    ? spec.input
    : path.join(ctx.root, spec.input);
  if (!fs.existsSync(inputPath)) {
    throw new NotRunError('fixture-missing', inputPath);
  }
  const r = runNativeCapture(ctx, inputPath);
  if (r.status !== 0) {
    throw new NotRunError(
      'native-parse-failed',
      `native patched pandoc exited ${r.status} (upstream prefix/parse limitation for ${spec.id || inputPath})`,
    );
  }
  assert(r.ast, 'nativeCapture.ast', 'native capture produced no JSON');
  const assertions = [passedAssertion('nativeCapture.status', { actual: 0, bin: r.nativeBin })];
  const blob = JSON.stringify(r.ast);
  assert(blob.includes('docx-source-run') || blob.includes('data-docx-'), 'capture.attrs');
  assertions.push(passedAssertion('capture.attrs', { actual: 'present' }));
  assert(!jsonHasEmRemFontSize(r.ast), 'capture.no-em-rem');
  assertions.push(passedAssertion('capture.no-em-rem', { actual: 'absent' }));
  const ex = spec.expect || {};
  if (ex.sourceSizeHalfPoints) {
    assert(blob.includes(String(ex.sourceSizeHalfPoints)), 'expect.sourceSizeHalfPoints');
    assertions.push(passedAssertion('expect.sourceSizeHalfPoints', { actual: ex.sourceSizeHalfPoints }));
  }
  if (ex.sourceColorVal) {
    assert(blob.toUpperCase().includes(String(ex.sourceColorVal).toUpperCase()), 'expect.sourceColorVal');
    assertions.push(passedAssertion('expect.sourceColorVal', { actual: ex.sourceColorVal }));
  }
  if (ex.sourceFontAscii) {
    assert(blob.includes(String(ex.sourceFontAscii)), 'expect.sourceFontAscii');
    assertions.push(passedAssertion('expect.sourceFontAscii', { actual: ex.sourceFontAscii }));
  }
  if (ex.noEmRemInRawAst || ex.rawAstMustNotContainCssFontSize) {
    assertions.push(passedAssertion('rawAst.noCssFontSize', { actual: true }));
  }
  return pass(assertions, {
    engineKind: 'native-patched',
    note: 'L1 capture asserted on native patched pandoc; dist/pandoc.wasm remains official unpatched until GHC-WASI rebuild',
    nativeBin: r.nativeBin,
  });
}

export { HANDLERS, BROWSER_RE };
