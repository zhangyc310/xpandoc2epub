#!/usr/bin/env node
// Local Lua filter probes. Not the global harness. Does not mark catalog cases passed.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const RUNNER = path.join(ROOT, 'packages', 'wasm-runner', 'pandoc-wasm-run.mjs');
const FILTERS = path.join(ROOT, 'filters');

function metaString(s) {
  return { t: 'MetaString', c: String(s) };
}
function metaBool(b) {
  return { t: 'MetaBool', c: Boolean(b) };
}
function toMeta(v) {
  if (v === null || v === undefined) return metaString('');
  if (typeof v === 'boolean') return metaBool(v);
  if (typeof v === 'number' || typeof v === 'string') return metaString(String(v));
  if (Array.isArray(v)) return { t: 'MetaList', c: v.map(toMeta) };
  if (typeof v === 'object') {
    const c = {};
    for (const [k, val] of Object.entries(v)) c[k] = toMeta(val);
    return { t: 'MetaMap', c };
  }
  return metaString(String(v));
}
function span(text, attrs, classes = ['docx-source-run']) {
  return {
    t: 'Span',
    c: [['', classes, Object.entries(attrs).map(([k, v]) => [k, String(v)])], [{ t: 'Str', c: text }]],
  };
}
function para(...inlines) {
  return { t: 'Para', c: inlines };
}
function header(level, ...inlines) {
  return { t: 'Header', c: [level, ['', [], []], inlines] };
}
function ast(protocol, blocks, extraMeta = {}) {
  const meta = {
    'docx-style-source': toMeta(protocol),
    ...extraMeta,
  };
  return { 'pandoc-api-version': [1, 23, 1, 2], meta, blocks };
}

const PROTOCOL_BASE = {
  protocol: 'docx-style-source',
  version: '1.0',
};

const FIXTURES = {
  'lua-st-01-kebab.json': ast(
    {
      protocol: 'docx-style-source',
      version: '1.0',
      'doc-defaults': {
        rPr: {
          rFonts: { ascii: 'Cambria', hAnsi: 'Cambria' },
          sz: '22',
          color: { val: '445566' },
        },
      },
    },
    [para(span('DocDefaultBody', { 'data-docx-rid': 'r-dd' }))],
  ),
  'lua-size-02.json': ast(
    {
      ...PROTOCOL_BASE,
      docDefaults: { rPr: { sz: '20' } },
    },
    [para(span('Hello', { 'data-docx-rid': 'r1', 'data-docx-size-hp': '24' }))],
  ),
  'lua-size-04.json': ast(
    {
      ...PROTOCOL_BASE,
      docDefaults: { rPr: { sz: '24' } },
    },
    [
      para(span('Body twelve', { 'data-docx-rid': 'r-body', 'data-docx-size-hp': '24' })),
      header(
        1,
        span('Title eighteen', { 'data-docx-rid': 'r-h', 'data-docx-size-hp': '36' }),
        span(' inner twelve', { 'data-docx-rid': 'r-h12', 'data-docx-size-hp': '24' }),
      ),
    ],
  ),
  'lua-st-05.json': ast(
    {
      ...PROTOCOL_BASE,
      docDefaults: { rPr: { rFonts: { ascii: 'Calibri' }, sz: '24' } },
      styles: {
        CharBlue: {
          id: 'CharBlue',
          type: 'character',
          rPr: { sz: '28', color: { val: '0000FF' } },
        },
      },
    },
    [
      para(
        span('Override', {
          'data-docx-rid': 'r-st5',
          'data-docx-rstyle': 'CharBlue',
          'data-docx-size-hp': '20',
          'data-docx-color': 'FF0000',
        }),
      ),
    ],
  ),
  'lua-st-07.json': ast(
    {
      ...PROTOCOL_BASE,
      docDefaults: { rPr: { sz: '24' } },
      styles: {
        Normal: { id: 'Normal', type: 'paragraph', rPr: { sz: '24' } },
      },
      contexts: {
        ctxMark: {
          paraStyle: 'Normal',
          markRpr: { sz: '60' },
        },
      },
    },
    [
      para(
        span('Body not mark', {
          'data-docx-rid': 'r-st7',
          'data-docx-context': 'ctxMark',
        }),
      ),
    ],
  ),
  'lua-color-01.json': ast(
    { ...PROTOCOL_BASE },
    [
      para(
        span('Red', { 'data-docx-rid': 'r-red', 'data-docx-color': 'FF0000' }),
        span('Green', { 'data-docx-rid': 'r-green', 'data-docx-color': '00ff00' }),
        span('Blue', { 'data-docx-rid': 'r-blue', 'data-docx-color': '0000FF' }),
      ),
    ],
  ),
  'lua-color-04.json': ast(
    {
      ...PROTOCOL_BASE,
      theme: {
        fonts: { major: { latin: 'Cambria' }, minor: { latin: 'Calibri' } },
        colors: { accent2: '4F81BD', accent1: 'C0504D' },
      },
    },
    [
      para(
        span('Tinted', {
          'data-docx-rid': 'r-tint',
          'data-docx-color': 'D99694',
          'data-docx-color-theme': 'accent2',
          'data-docx-color-tint': '99',
        }),
        span('Shaded', {
          'data-docx-rid': 'r-shade',
          'data-docx-color-theme': 'accent1',
          'data-docx-color-shade': 'BF',
        }),
      ),
    ],
  ),
  'lua-font-09.json': ast(
    { ...PROTOCOL_BASE },
    [
      para(
        span('X', {
          'data-docx-rid': 'r-font',
          'data-docx-font-ascii': 'Foo";} body{background:url(x);font-family:"Bar',
        }),
      ),
    ],
  ),
  'lua-cap-12.json': ast(
    {
      protocol: 'docx-style-source',
      version: '2.0',
      docDefaults: { rPr: { sz: '24', color: { val: 'FF0000' } } },
    },
    [para(span('Keep', { 'data-docx-rid': 'r-cap', 'data-docx-size-hp': '24', 'data-docx-color': 'FF0000' }))],
  ),
  'lua-size-13.json': ast(
    { ...PROTOCOL_BASE, docDefaults: { rPr: { sz: '24' } } },
    [
      para({
        t: 'Superscript',
        c: [span('2', { 'data-docx-rid': 'r-sup', 'data-docx-size-hp': '24' })],
      }),
    ],
  ),
};

function writeFixtures() {
  for (const [name, data] of Object.entries(FIXTURES)) {
    fs.writeFileSync(path.join(__dirname, name), `${JSON.stringify(data, null, 2)}\n`);
  }
}

function copyFilters(job) {
  const dest = path.join(job, 'filters');
  fs.mkdirSync(path.join(dest, 'lib'), { recursive: true });
  fs.copyFileSync(path.join(FILTERS, 'docx-style.lua'), path.join(dest, 'docx-style.lua'));
  for (const f of fs.readdirSync(path.join(FILTERS, 'lib'))) {
    if (f.endsWith('.lua')) {
      fs.copyFileSync(path.join(FILTERS, 'lib', f), path.join(dest, 'lib', f));
    }
  }
}

function runFilter(job, inputName, outputName, extraMeta = []) {
  const args = [
    RUNNER,
    `--dir=${job}`,
    '--',
    inputName,
    '-f',
    'json',
    '-t',
    'json',
    '--lua-filter=filters/docx-style.lua',
    '-M',
    'docx-preserve-font=true',
    '-M',
    'docx-preserve-color=true',
    '-M',
    'docx-preserve-size=true',
    '-M',
    'docx-preserve-highlight=true',
    ...extraMeta,
    '-o',
    outputName,
  ];
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: false,
  });
  return r;
}

function loadJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function walkSpans(blocks, acc = []) {
  const visitInline = (el) => {
    if (!el || typeof el !== 'object') return;
    if (el.t === 'Span') {
      acc.push(el);
      const content = el.c?.[1] || [];
      content.forEach(visitInline);
      return;
    }
    if (Array.isArray(el.c)) el.c.forEach((x) => (Array.isArray(x) ? x.forEach(visitInline) : visitInline(x)));
    if (el.t === 'Superscript' || el.t === 'Subscript') (el.c || []).forEach(visitInline);
  };
  const visitBlock = (b) => {
    if (!b) return;
    if (b.t === 'Para' || b.t === 'Plain') (b.c || []).forEach(visitInline);
    else if (b.t === 'Header') (b.c?.[2] || []).forEach(visitInline);
    else if (Array.isArray(b.c)) b.c.forEach((x) => (x && x.t ? visitBlock(x) : visitInline(x)));
  };
  (blocks || []).forEach(visitBlock);
  return acc;
}

function attrMap(spanEl) {
  const triples = spanEl.c?.[0]?.[2] || [];
  const o = {};
  for (const [k, v] of triples) o[k] = v;
  return o;
}
function classList(spanEl) {
  return spanEl.c?.[0]?.[1] || [];
}
function stringifyInlines(inlines) {
  let s = '';
  for (const el of inlines || []) {
    if (el.t === 'Str') s += el.c;
    else if (el.t === 'Space') s += ' ';
    else if (el.c && Array.isArray(el.c) && el.t !== 'Span') s += stringifyInlines(el.c);
    else if (el.t === 'Span') s += stringifyInlines(el.c?.[1]);
  }
  return s;
}

function metaCss(doc) {
  const node = doc.meta?.['docx-style-css'];
  if (!node) return '';
  if (node.t === 'MetaString') return node.c || '';
  if (typeof node === 'string') return node;
  return '';
}

function cssForClass(cssText, cls) {
  const re = new RegExp(`\\.${cls}\\{([^}]*)\\}`);
  const m = cssText.match(re);
  return m ? m[1] : '';
}

function fail(msg) {
  throw new Error(msg);
}

function assert(cond, msg) {
  if (!cond) fail(msg);
}

const results = [];

function runCase(name, fn) {
  const job = fs.mkdtempSync(path.join(os.tmpdir(), `xpandoc-lua-${name}-`));
  copyFilters(job);
  try {
    const info = fn(job) || {};
    results.push({ name, ok: true, exit: info.exit ?? 0, job, ...info });
    console.log(`PASS ${name}${info.detail ? ` — ${info.detail}` : ''}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message, job });
    console.error(`FAIL ${name}: ${err.message}`);
  }
}

writeFixtures();

runCase('ST-01-kebab-doc-defaults', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-st-01-kebab.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=auto',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  const spans = walkSpans(doc.blocks);
  assert(spans.length >= 1, 'expected a span');
  const cls = classList(spans[0]);
  assert(cls.includes('docx-normalized-run'), `normalized class, got ${cls}`);
  assert(css.includes('font-family:Cambria') || css.includes('font-family:"Cambria"'), `Cambria in ${css}`);
  assert(css.toUpperCase().includes('#445566'), `color in ${css}`);
  assert(css.includes('font-size:1rem'), `docDefaults 11pt as base → 1rem, got ${css}`);
  return { exit: r.status, detail: css };
});

runCase('SIZE-02', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-size-02.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=10pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const spans = walkSpans(doc.blocks);
  const css = metaCss(doc);
  assert(spans.length >= 1, 'expected a span');
  const cls = classList(spans[0]);
  assert(cls.includes('docx-normalized-run'), 'normalized class');
  const sClass = cls.find((c) => c.startsWith('docx-s-'));
  assert(sClass, 'hash class');
  const body = cssForClass(css, sClass);
  assert(body.includes('font-size:1.2rem'), `expected 1.2rem in ${body}`);
  assert(!body.includes('2.25'), 'must not be 2.25');
  return { exit: r.status, detail: body, css };
});

runCase('SIZE-04', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-size-04.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=container-em',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  const headerBlock = doc.blocks.find((b) => b.t === 'Header');
  const hSpans = walkSpans([headerBlock]);
  assert(hSpans.length >= 2, `expected 18pt + 12pt header runs, got ${hSpans.length}`);
  const h18 = cssForClass(css, classList(hSpans[0]).find((c) => c.startsWith('docx-s-')));
  const h12 = cssForClass(css, classList(hSpans[1]).find((c) => c.startsWith('docx-s-')));
  assert(h18.includes('font-size:1em'), `header 18pt inner should be 1em, got ${h18}`);
  assert(!h18.includes('2.25'), 'SIZE-04 must not become 2.25');
  assert(h12.includes('font-size:0.6667em'), `header 12pt inner should be 0.6667em, got ${h12}`);
  const para = doc.blocks.find((b) => b.t === 'Para');
  const pSpans = walkSpans([para]);
  const pBody = cssForClass(css, classList(pSpans[0]).find((c) => c.startsWith('docx-s-')));
  assert(pBody.includes('font-size:1em'), `body should be 1em, got ${pBody}`);
  return { exit: r.status, detail: `header18=${h18}; header12=${h12}; body=${pBody}` };
});

runCase('ST-05', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-st-05.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  const sp = walkSpans(doc.blocks)[0];
  const cls = classList(sp).find((c) => c.startsWith('docx-s-'));
  const body = cssForClass(css, cls);
  assert(body.includes('color:#FF0000'), `direct red, got ${body}`);
  assert(body.includes('font-size:0.8333rem') || body.includes('font-size:0.833rem'), `10pt/12pt, got ${body}`);
  assert(!body.includes('color:#0000FF'), 'must not keep style blue');
  assert(body.includes('font-family:"Calibri"'), `inherited font, got ${body}`);
  return { exit: r.status, detail: body };
});

runCase('ST-07', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-st-07.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  const sp = walkSpans(doc.blocks)[0];
  const cls = classList(sp).find((c) => c.startsWith('docx-s-'));
  const body = cssForClass(css, cls);
  assert(body.includes('font-size:1rem'), `body 12pt → 1rem, not 30pt; got ${body}`);
  assert(!body.includes('2.5rem'), 'mark 30pt must not apply');
  return { exit: r.status, detail: body };
});

runCase('COLOR-01', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-color-01.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  assert(css.includes('color:#FF0000'), css);
  assert(css.includes('color:#00FF00'), css);
  assert(css.includes('color:#0000FF'), css);
  const spans = walkSpans(doc.blocks);
  assert(attrMap(spans[0])['data-docx-color'] === 'FF0000', 'source val kept');
  return { exit: r.status, detail: 'RGB normalized' };
});

runCase('COLOR-04', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-color-04.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  assert(css.includes('color:#95B3D7'), `golden tint, got ${css}`);
  assert(css.includes('color:#943634'), `golden shade, got ${css}`);
  assert(!css.includes('color:#D99694'), 'must ignore cached val');
  return { exit: r.status, detail: '4F81BD+tint99 → 95B3D7; C0504D+shadeBF → 943634' };
});

runCase('FONT-09', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-font-09.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  assert(css.includes('font-family:"'), `expected quoted font-family: ${css}`);
  assert(!css.includes('@font-face'), `no @font-face: ${css}`);
  assert(!css.includes('@import'), `no @import: ${css}`);
  assert((css.match(/\.docx-s-[0-9a-f]+\{/g) || []).length === 1, `one rule: ${css}`);
  // Extra { } from the font name must be escaped so they are not new rules.
  assert(css.includes('\\{') || css.includes('\\}'), `escaped braces: ${css}`);
  assert(css.includes('\\;') || css.includes('\\"'), `escaped ; or quotes: ${css}`);
  return { exit: r.status, detail: css };
});

runCase('CAP-12', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-cap-12.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status} (filter identity, pandoc still 0)`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  assert(!css.includes('{'), `no CSS for unknown major, got ${css}`);
  const sp = walkSpans(doc.blocks)[0];
  assert(classList(sp).includes('docx-source-run'), 'identity keeps source-run');
  assert(!classList(sp).includes('docx-normalized-run'), 'must not normalize');
  assert(String(r.stderr).includes('PROTOCOL_UNSUPPORTED_MAJOR'), `diag missing: ${r.stderr}`);
  return { exit: r.status, detail: 'unknown major identity' };
});

runCase('SIZE-13', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-size-13.json'), path.join(job, 'source.json'));
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  assert(!css.includes('font-size'), `no font-size inside superscript: ${css}`);
  assert(doc.blocks[0].c.some((x) => x.t === 'Superscript'), 'Superscript kept');
  return { exit: r.status, detail: 'no double shrink' };
});

runCase('PROTOCOL_MISSING', (job) => {
  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {},
    blocks: [para(span('X', { 'data-docx-rid': 'r-miss', 'data-docx-color': 'FF0000' }))],
  };
  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r.status === 0, `exit ${r.status}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  assert(!css.includes('{'), `no CSS: ${css}`);
  const sp = walkSpans(doc.blocks)[0];
  assert(classList(sp).includes('docx-source-run'), 'identity');
  assert(String(r.stderr).includes('PROTOCOL_MISSING'), r.stderr);
  assert(String(r.stderr).includes('"severity":"error"'), 'preserve + missing is error');
  return { exit: r.status, detail: 'identity + error' };
});

runCase('second-pass-identity', (job) => {
  fs.copyFileSync(path.join(__dirname, 'lua-color-01.json'), path.join(job, 'source.json'));
  const r1 = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r1.status === 0, `pass1 exit ${r1.status} ${r1.stderr}`);
  const r2 = runFilter(job, 'normalized.json', 'normalized2.json', [
    '-M', 'docx-scale-profile=root-rem',
    '-M', 'docx-base-size=12pt',
  ]);
  assert(r2.status === 0, `pass2 exit ${r2.status} ${r2.stderr}`);
  const a = loadJson(path.join(job, 'normalized.json'));
  const b = loadJson(path.join(job, 'normalized2.json'));
  const sa = walkSpans(a.blocks);
  const sb = walkSpans(b.blocks);
  assert(sa.length === sb.length, `span count ${sa.length} vs ${sb.length}`);
  assert(JSON.stringify(a.blocks) === JSON.stringify(b.blocks), 'blocks must be identical');
  for (const sp of sb) {
    const nest = (sp.c?.[1] || []).filter((x) => x.t === 'Span');
    assert(nest.length === 0, 'no extra nested spans');
  }
  return { exit: r2.status, detail: `spans=${sa.length}` };
});

runCase('PARA-01-align-indent-spacing-border-outline', (job) => {
  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {
      'docx-style-source': {
        t: 'MetaMap',
        c: {
          protocol: { t: 'MetaString', c: 'docx-style-source' },
          version: { t: 'MetaString', c: '1.0' },
          'page-layout': {
            t: 'MetaMap',
            c: {
              pgW: { t: 'MetaString', c: '11906' },
              marLeft: { t: 'MetaString', c: '1440' },
              marRight: { t: 'MetaString', c: '1440' },
              linePitch: { t: 'MetaString', c: '312' },
            },
          },
          styles: {
            t: 'MetaList',
            c: [
              { t: 'MetaMap', c: { id: { t: 'MetaString', c: 'Normal' }, type: { t: 'MetaString', c: 'paragraph' }, default: { t: 'MetaString', c: '1' } } },
            ],
          },
          contexts: {
            t: 'MetaMap',
            c: {
              ctx1: {
                t: 'MetaMap',
                c: {
                  pStyle: { t: 'MetaString', c: 'Normal' },
                  pPr: {
                    t: 'MetaMap',
                    c: {
                      jc: { t: 'MetaString', c: 'center' },
                      ind: { t: 'MetaMap', c: { leftChars: { t: 'MetaString', c: '200' }, hangingChars: { t: 'MetaString', c: '200' } } },
                      spacing: { t: 'MetaMap', c: { line: { t: 'MetaString', c: '560' }, lineRule: { t: 'MetaString', c: 'exact' }, before: { t: 'MetaString', c: '240' } } },
                      contextualSpacing: { t: 'MetaBool', c: true },
                    },
                  },
                },
              },
              ctx2: {
                t: 'MetaMap',
                c: {
                  pStyle: { t: 'MetaString', c: 'Normal' },
                  pPr: {
                    t: 'MetaMap',
                    c: {
                      spacing: { t: 'MetaMap', c: { before: { t: 'MetaString', c: '240' }, after: { t: 'MetaString', c: '240' } } },
                      contextualSpacing: { t: 'MetaBool', c: true },
                    },
                  },
                },
              },
              ctxBox: {
                t: 'MetaMap',
                c: {
                  pPr: {
                    t: 'MetaMap',
                    c: {
                      pBdr: {
                        t: 'MetaMap',
                        c: {
                          top: { t: 'MetaMap', c: { val: { t: 'MetaString', c: 'single' }, sz: { t: 'MetaString', c: '4' }, color: { t: 'MetaString', c: 'auto' } } },
                          left: { t: 'MetaMap', c: { val: { t: 'MetaString', c: 'single' }, sz: { t: 'MetaString', c: '4' }, color: { t: 'MetaString', c: 'auto' } } },
                          bottom: { t: 'MetaMap', c: { val: { t: 'MetaString', c: 'single' }, sz: { t: 'MetaString', c: '4' }, color: { t: 'MetaString', c: 'auto' } } },
                          right: { t: 'MetaMap', c: { val: { t: 'MetaString', c: 'single' }, sz: { t: 'MetaString', c: '4' }, color: { t: 'MetaString', c: 'auto' } } },
                          between: { t: 'MetaMap', c: { val: { t: 'MetaString', c: 'single' }, sz: { t: 'MetaString', c: '4' }, color: { t: 'MetaString', c: 'auto' } } },
                        },
                      },
                      shd: { t: 'MetaMap', c: { val: { t: 'MetaString', c: 'clear' }, fill: { t: 'MetaString', c: 'DEEAF6' } } },
                    },
                  },
                },
              },
              ctxOut: {
                t: 'MetaMap',
                c: {
                  pPr: { t: 'MetaMap', c: { outlineLvl: { t: 'MetaString', c: '1' } } },
                },
              },
            },
          },
        },
      },
    },
    blocks: [
      { t: 'BlockQuote', c: [para(span('P1', { 'data-docx-rid': 'r1', 'data-docx-context': 'ctx1' }))] },
      para(span('P2', { 'data-docx-rid': 'r2', 'data-docx-context': 'ctx2' })),
      para(span('B1', { 'data-docx-rid': 'r3', 'data-docx-context': 'ctxBox' })),
      para(span('B2', { 'data-docx-rid': 'r4', 'data-docx-context': 'ctxBox' })),
      para(span('H2', { 'data-docx-rid': 'r5', 'data-docx-context': 'ctxOut' })),
    ],
  };
  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);
  const r = runFilter(job, 'source.json', 'normalized.json', [
    '-M', 'docx-scale-profile=container-em',
    '-M', 'docx-base-size=10.5pt',
  ]);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  assert(css.includes('text-align:center'), `center align: ${css}`);
  assert(css.includes('margin-left:2em'), `left 2em: ${css}`);
  assert(css.includes('text-indent:-2em'), `hanging -2em: ${css}`);
  assert(css.includes('line-height:28pt'), `exact 28pt: ${css}`);
  assert(css.includes('margin-top:0'), `contextualSpacing margin-top:0: ${css}`);
  assert(css.includes('background-color:#DEEAF6'), `box shading: ${css}`);
  assert(css.includes('border-top:0.5pt solid currentColor'), `between border-top: ${css}`);
  assert(!doc.blocks.some((b) => b.t === 'BlockQuote'), 'non-quote BlockQuote unwrapped');
  const boxDivs = doc.blocks.filter((b) => b.t === 'Div' && (b.c?.[0]?.[1] || []).includes('docx-p-box'));
  assert(boxDivs.length === 1 && boxDivs[0].c[1].length === 2, 'two adjacent bordered paras merged into 1 box');
  const hdrs = doc.blocks.filter((b) => b.t === 'Header' && b.c[0] === 2);
  assert(hdrs.length === 1, 'outlineLvl=1 promoted to level 2 Header');
  return { exit: r.status, detail: 'align+indent+spacing+contextual+box+outline' };
});

runCase('STYLE-TABLE-01-table-conditionals-toggle-header', (job) => {
  const mkCell = (text, ctxId, rId) => [
    ['', [], []],
    { t: 'AlignDefault' },
    1,
    1,
    [{ t: 'Plain', c: [span(text, { 'data-docx-rid': rId, 'data-docx-context': ctxId })] }],
  ];
  const mkRow = (...cells) => [['', [], []], cells];
  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {
      'docx-style-source': toMeta({
        protocol: 'docx-style-source',
        version: '1.0',
        styles: [
          {
            id: 'Heading1',
            type: 'paragraph',
            name: 'heading 1',
            pPr: {
              spacing: { before: '360', after: '120', line: '360', lineRule: 'auto' },
              keepNext: true,
            },
            rPr: { bold: true, sz: '32' },
          },
          {
            id: 'BoldPara',
            type: 'paragraph',
            name: 'BoldPara',
            rPr: { bold: true },
          },
          {
            id: 'BoldChar',
            type: 'character',
            name: 'BoldChar',
            rPr: { bold: true, color: { val: 'C00000' } },
          },
          {
            id: 'GridTable4',
            type: 'table',
            name: 'Grid Table 4 - Accent 1',
            tblPr: {
              tblBorders: {
                top: { val: 'single', sz: '8', color: '4472C4' },
                bottom: { val: 'single', sz: '8', color: '4472C4' },
                insideH: { val: 'single', sz: '4', color: '8EAADB' },
              },
              tblCellMar: {
                top: { w: '50', type: 'dxa' },
                bottom: { w: '50', type: 'dxa' },
                left: { w: '108', type: 'dxa' },
                right: { w: '108', type: 'dxa' },
              },
              tblStyleRowBandSize: '1',
              tblStyleColBandSize: '1',
            },
            tblStylePr: [
              {
                type: 'firstRow',
                pPr: { jc: 'center' },
                rPr: { bold: true, color: { val: 'FFFFFF' } },
                shd: { val: 'clear', fill: '4472C4' },
              },
              {
                type: 'lastRow',
                rPr: { bold: true },
                tcBorders: {
                  top: { val: 'double', sz: '4', color: '4472C4' },
                },
              },
              {
                type: 'firstCol',
                rPr: { bold: true, color: { val: '2F5496' } },
              },
              {
                type: 'band1Horz',
                shd: { val: 'clear', fill: 'D9E2F3' },
              },
            ],
          },
        ],
        contexts: {
          ctxH1: { pStyle: 'Heading1' },
          ctxXor: { pStyle: 'BoldPara', rStyle: 'BoldChar' },
          ctxHdr1: {
            table: {
              style: 'GridTable4',
              firstRow: '1',
              lastRow: '1',
              firstColumn: '1',
              rowCnfStyle: '100000000000',
              cellCnfStyle: '101000000000',
            },
          },
          ctxHdr2: {
            table: {
              style: 'GridTable4',
              firstRow: '1',
              lastRow: '1',
              firstColumn: '1',
              rowCnfStyle: '100000000000',
            },
          },
          ctxBodyOdd: {
            table: {
              style: 'GridTable4',
              firstRow: '1',
              lastRow: '1',
              firstColumn: '1',
              rowCnfStyle: '000000100000',
            },
          },
          ctxTotalLeft: {
            table: {
              style: 'GridTable4',
              firstRow: '1',
              lastRow: '1',
              firstColumn: '1',
              rowCnfStyle: '010000000000',
              cellCnfStyle: '011000000000',
            },
          },
          ctxTotalVal: {
            table: {
              style: 'GridTable4',
              firstRow: '1',
              lastRow: '1',
              firstColumn: '1',
              rowCnfStyle: '010000000000',
            },
          },
        },
      }),
    },
    blocks: [
      header(1, span('H1 Title', { 'data-docx-rid': 'rh1', 'data-docx-context': 'ctxH1' })),
      para({
        t: 'Span',
        c: [
          ['', ['docx-source-run'], [['data-docx-rid', 'rxor'], ['data-docx-context', 'ctxXor']]],
          [{ t: 'Strong', c: [{ t: 'Str', c: 'ToggleXorText' }] }],
        ],
      }),
      {
        t: 'Table',
        c: [
          ['', [], []],
          [null, []],
          [
            [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }],
            [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }],
          ],
          [['', [], []], [mkRow(mkCell('地区', 'ctxHdr1', 'rc1'), mkCell('合计值', 'ctxHdr2', 'rc2'))]],
          [
            [
              ['', [], []],
              0,
              [],
              [
                mkRow(mkCell('华东', 'ctxBodyOdd', 'rc3'), mkCell('120', 'ctxBodyOdd', 'rc4')),
                mkRow(mkCell('合计', 'ctxTotalLeft', 'rc5'), mkCell('120', 'ctxTotalVal', 'rc6')),
              ],
            ],
          ],
          [['', [], []], []],
        ],
      },
    ],
  };
  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);
  const r = runFilter(job, 'source.json', 'normalized.json', []);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  assert(css.includes('margin-top:18pt'), `Header spacing before: ${css}`);
  assert(css.includes('line-height:1.5'), `Header line-height: ${css}`);
  assert(css.includes('color:#C00000'), `BoldChar color #C00000: ${css}`);
  assert(css.includes('font-weight:normal'), `XOR toggle unbolds: ${css}`);
  assert(!doc.blocks.some((b) => b.t === 'Para' && JSON.stringify(b).includes('"t":"Strong"')), 'Strong unwrapped on XOR false');
  assert(css.includes('background-color:#4472C4'), `firstRow blue fill: ${css}`);
  assert(css.includes('background-color:#D9E2F3'), `band1Horz fill: ${css}`);
  assert(css.includes('border-top:2.25pt double #4472C4'), `lastRow double border-top: ${css}`);
  const tbl = doc.blocks.find((b) => b.t === 'Table');
  assert(tbl && tbl.c[0][1].includes('docx-table'), 'table has docx-table class');
  const hdrJson = JSON.stringify(tbl.c[3]);
  assert(hdrJson.includes('地区'), 'header cell present');
  const bodyRows = tbl.c[4][0][3];
  const aboveLastCellClasses = bodyRows[0][1][1][0][1];
  const aboveLastCls = aboveLastCellClasses.find((c) => c.startsWith('docx-s-'));
  const aboveLastCssMatch = css.match(new RegExp(`\\.${aboveLastCls}\\{([^}]*)\\}`));
  assert(aboveLastCssMatch && !aboveLastCssMatch[1].includes('border-bottom:'), `insideH suppressed above lastRow: ${aboveLastCssMatch?.[0]}`);
  return { exit: r.status, detail: 'header-ppr+xor-toggle+tbl-conditionals+lastrow-double' };
});

runCase('NUMBERING-LIST-01-multilevel-chinese-bullets-headings', (job) => {
  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {
      'docx-style-source': toMeta({
        protocol: 'docx-style-source',
        version: '1.0',
        numbering: {
          picBullets: [
            { id: '0', target: 'media/file0.png', style: 'width:9.75pt;height:9.75pt' },
          ],
          abstractNums: [
            {
              abstractNumId: '10',
              multiLevelType: 'multilevel',
              levels: [
                { ilvl: '0', numFmt: 'decimal', lvlText: '%1.', start: '1', suff: 'tab', pPr: { ind: { left: '360', hanging: '360' } } },
                { ilvl: '1', numFmt: 'decimal', lvlText: '%1.%2', start: '1', suff: 'space', pPr: { ind: { left: '720', hanging: '360' } } },
                { ilvl: '2', numFmt: 'lowerRoman', lvlText: '%1.%2.%3', isLgl: true, start: '1', suff: 'nothing', pPr: { ind: { left: '1080', hanging: '360' } } },
              ],
            },
            {
              abstractNumId: '20',
              multiLevelType: 'multilevel',
              levels: [
                { ilvl: '0', numFmt: 'chineseCounting', lvlText: '%1、', start: '1', suff: 'nothing', pPr: { ind: { left: '420', hanging: '420' } } },
                { ilvl: '1', numFmt: 'decimalEnclosedCircleChinese', lvlText: '%2', start: '1', suff: 'tab', pPr: { ind: { left: '840', hanging: '420' }, tabs: [{ val: 'num', pos: '840' }] } },
              ],
            },
            {
              abstractNumId: '30',
              multiLevelType: 'hybridMultilevel',
              levels: [
                { ilvl: '0', numFmt: 'bullet', lvlText: '\uF0D8', rPr: { rFonts: { ascii: 'Wingdings' } }, pPr: { ind: { left: '420', hanging: '420' } } },
                { ilvl: '1', numFmt: 'bullet', lvlText: '\uF0B7', lvlPicBulletId: '0', pPr: { ind: { left: '840', hanging: '420' } } },
              ],
            },
            {
              abstractNumId: '40',
              multiLevelType: 'multilevel',
              levels: [
                { ilvl: '0', numFmt: 'decimal', lvlText: '%1', pStyle: 'Heading1', start: '1', suff: 'tab' },
                { ilvl: '1', numFmt: 'decimal', lvlText: '%1.%2', pStyle: 'Heading2', start: '1', suff: 'space' },
              ],
            },
          ],
          nums: [
            { numId: '1', abstractNumId: '10' },
            { numId: '2', abstractNumId: '20' },
            { numId: '3', abstractNumId: '30' },
            { numId: '4', abstractNumId: '40' },
            { numId: '6', abstractNumId: '10', lvlOverrides: [
              {ilvl:'0',lvl:{ilvl:'0',numFmt:'upperRoman',lvlText:'%1)',start:'1'}},
              {ilvl:'1',startOverride:'5'},
              {ilvl:'2',lvl:{ilvl:'2',numFmt:'decimal',lvlText:'keep%3',lvlRestart:'0',start:'1'}}] },
            { numId: '5', abstractNumId: '10', lvlOverrides: [{ ilvl: '0', startOverride: '1' }] },
          ],
        },
        styles: [
          { id: 'Heading1', type: 'paragraph', name: 'heading 1', pPr: { numPr: { numId: '4', ilvl: '0' } } },
          { id: 'Heading2', type: 'paragraph', name: 'heading 2', pPr: { numPr: { numId: '4', ilvl: '1' } } },
        ],
        contexts: {
          ctxH1: { pStyle: 'Heading1', numId: '4', ilvl: '0' },
          ctxH2: { pStyle: 'Heading2', numId: '4', ilvl: '1' },
          ctxL1: { numId: '1', ilvl: '0' },
          ctxL2: { numId: '1', ilvl: '1' },
          ctxL3: { numId: '1', ilvl: '2' },
          ctxOuter: { numId:'6', ilvl:'0' },
          ctxChild: { numId:'6', ilvl:'1' },
          ctxKeep: { numId:'6', ilvl:'2' },
          ctxRst: { numId: '5', ilvl: '0' },
          ctxCn1: { numId: '2', ilvl: '0' },
          ctxCirc: { numId: '2', ilvl: '1' },
          ctxWd: { numId: '3', ilvl: '0' },
          ctxPic: { numId: '3', ilvl: '1' },
        },
      }),
    },
    blocks: [
      header(1, span('Overview', { 'data-docx-rid': 'r1', 'data-docx-context': 'ctxH1' })),
      header(2, span('Details', { 'data-docx-rid': 'r2', 'data-docx-context': 'ctxH2' })),
      {
        t: 'OrderedList',
        c: [
          [1, { t: 'Decimal' }, { t: 'Period' }],
          [
            [
              para(span('Top item', { 'data-docx-rid': 'r3', 'data-docx-context': 'ctxL1' })),
              {
                t: 'OrderedList',
                c: [
                  [1, { t: 'Decimal' }, { t: 'Period' }],
                  [
                    [
                      para(span('Mid item', { 'data-docx-rid': 'r4', 'data-docx-context': 'ctxL2' })),
                      {
                        t: 'OrderedList',
                        c: [
                          [1, { t: 'Decimal' }, { t: 'Period' }],
                          [[para(span('Legal item', { 'data-docx-rid': 'r5', 'data-docx-context': 'ctxL3' }))]],
                        ],
                      },
                    ],
                  ],
                ],
              },
            ],
            [para(span('Top item 2', { 'data-docx-rid': 'r6', 'data-docx-context': 'ctxL1' }))],
          ],
        ],
      },
      {
        t: 'OrderedList',
        c: [
          [1, { t: 'Decimal' }, { t: 'Period' }],
          [...['ctxOuter','ctxChild','ctxKeep','ctxOuter','ctxChild','ctxKeep'].map((id,i)=>
            [para(span('Probe'+i,{'data-docx-rid':'probe'+i,'data-docx-context':id}))]),
            [para(span('Restarted', { 'data-docx-rid': 'r7', 'data-docx-context': 'ctxRst' }))]],
        ],
      },
      {
        t: 'OrderedList',
        c: [
          [1, { t: 'Decimal' }, { t: 'Period' }],
          [
            [
              para(span('Chinese', { 'data-docx-rid': 'r8', 'data-docx-context': 'ctxCn1' })),
              {
                t: 'OrderedList',
                c: [
                  [1, { t: 'Decimal' }, { t: 'Period' }],
                  [[para(span('Circled', { 'data-docx-rid': 'r9', 'data-docx-context': 'ctxCirc' }))]],
                ],
              },
            ],
          ],
        ],
      },
      {
        t: 'BulletList',
        c: [
          [para(span('Wingdings item', { 'data-docx-rid': 'r10', 'data-docx-context': 'ctxWd' }))],
          [para(span('Picture bullet', { 'data-docx-rid': 'r11', 'data-docx-context': 'ctxPic' }))],
        ],
      },
    ],
  };
  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);
  const r = runFilter(job, 'source.json', 'normalized.json', []);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const dump = JSON.stringify(doc.blocks);
  for (const mark of ['I)','I.5','II.5','keep2']) assert(dump.includes('"'+mark+'"'), 'missing instance marker '+mark);
  assert(dump.includes('docx-list'), 'rendered with docx-list wrapper');
  assert(dump.includes('"1"') && dump.includes('"1.1"'), `heading numbering missing: ${dump}`);
  assert(dump.includes('"1."') && dump.includes('"1.1"') && dump.includes('"1.1.1"'), `multi-level / isLgl numbering missing: ${dump}`);
  assert(dump.includes('"2."'), `second level-1 item should be 2.: ${dump}`);
  assert(dump.includes('"一、"') && dump.includes('"①"'), `Chinese/circled numbering missing: ${dump}`);
  assert(dump.includes('"➢"'), `Wingdings PUA 0xF0D8 should map to ➢: ${dump}`);
  assert(!dump.includes('\uF0D8'), 'raw PUA 0xF0D8 must not remain');
  assert(dump.includes('"t":"Image"') && dump.includes('assets/media/file0.png'), `picture bullet Image missing: ${dump}`);
  assert(dump.includes('docx-list-item'), 'rendered with docx-list-item structure');
  return { exit: r.status, detail: 'multilevel+isLgl+chinese+circled+wingdings+picBullet+heading' };
});

runCase('SECTION-PAGE-01-bg-cols-borders-watermarks', (job) => {
  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {
      'docx-preserve-color': metaBool(true),
      'docx-preserve-font': metaBool(true),
      'docx-style-source': toMeta({
        protocol: 'docx-style-source',
        version: '1.0',
        background: { color: 'FFF2CC' },
        sections: [
          {
            id: 'sec000',
            type: 'continuous',
            cols: { num: '2', space: '425', sep: true },
          },
          {
            id: 'sec001',
            type: 'continuous',
            cols: {
              num: '3',
              space: '420',
              sep: true,
              equalWidth: false,
              colDefs: [{ w: '2000', space: '420' }, { w: '2600', space: '420' }, { w: '3586' }],
            },
          },
          {
            id: 'sec002',
            type: 'nextPage',
            pgBorders: {
              offsetFrom: 'page',
              top: { val: 'thinThickSmallGap', sz: '24', space: '24', color: '1F3864' },
              left: { val: 'thinThickSmallGap', sz: '24', space: '24', color: '1F3864' },
              bottom: { val: 'thickThinSmallGap', sz: '24', space: '24', color: '1F3864' },
              right: { val: 'thickThinSmallGap', sz: '24', space: '24', color: '1F3864' },
            },
          },
          {
            id: 'sec003',
            type: 'nextPage',
            watermark: {
              kind: 'text',
              text: '内部资料',
              font: '宋体',
              color: 'silver',
              opacity: '.5',
              rotation: '315',
            },
          },
          {
            id: 'sec004',
            type: 'nextPage',
            watermark: {
              kind: 'picture',
              target: 'media/image1.png',
              mediaPath: 'media/image1.png',
              gain: '19661f',
              blacklevel: '22938f',
            },
          },
          {
            id: 'sec005',
            type: 'nextPage',
          },
        ],
        contexts: {
          ctx0: { part: 'document', sectionId: 'sec000' },
          ctx1: { part: 'document', sectionId: 'sec001' },
          ctx2: { part: 'document', sectionId: 'sec002' },
          ctx3: { part: 'document', sectionId: 'sec003' },
          ctx4: { part: 'document', sectionId: 'sec004' },
          ctx5: { part: 'document', sectionId: 'sec005' },
        },
      }),
    },
    blocks: [
      para(span('Two column A', { 'data-docx-rid': 'r1', 'data-docx-context': 'ctx0' })),
      para(span('Two column B', { 'data-docx-rid': 'r2', 'data-docx-context': 'ctx0' })),
      para(
        span('Col1 text', { 'data-docx-rid': 'r3', 'data-docx-context': 'ctx1' }),
        { t: 'Span', c: [['', ['docx-col-break'], []], []] },
      ),
      para(span('Col2 text', { 'data-docx-rid': 'r4', 'data-docx-context': 'ctx1' })),
      para(span('Col3 text', { 'data-docx-rid': 'r5', 'data-docx-context': 'ctx1' })),
      para(span('Bordered page', { 'data-docx-rid': 'r6', 'data-docx-context': 'ctx2' })),
      para(span('Text watermark page', { 'data-docx-rid': 'r7', 'data-docx-context': 'ctx3' })),
      para(span('Picture watermark page', { 'data-docx-rid': 'r8', 'data-docx-context': 'ctx4' })),
      para(span('Clean page after cutoff', { 'data-docx-rid': 'r9', 'data-docx-context': 'ctx5' })),
    ],
  };
  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);
  const r = runFilter(job, 'source.json', 'normalized.json', []);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const cssText = doc.meta['docx-style-css']?.c || '';
  const dump = JSON.stringify(doc.blocks);
  assert(cssText.includes('body{background-color:#FFF2CC}'), `missing body background CSS: ${cssText}`);
  assert(cssText.includes('column-count:2') && cssText.includes('column-rule:0.75pt solid #808080'), `missing 2-col CSS: ${cssText}`);
  assert(cssText.includes('grid-template-columns:2000fr 2600fr 3586fr'), `missing unequal 3-col grid CSS: ${cssText}`);
  assert(cssText.includes('#1F3864'), `missing border color CSS: ${cssText}`);
  assert(cssText.includes('rotate(315deg)'), `missing text watermark rotation: ${cssText}`);
  assert(dump.includes('docx-cols-equal') && dump.includes('docx-cols-grid') && dump.includes('docx-col-cell'), 'missing col classes');
  assert(!dump.includes('docx-col-break'), 'docx-col-break marker must be stripped after column split');
  assert(dump.includes('docx-section-border-outer') && dump.includes('docx-section-border-inner'), 'missing double border wrappers');
  assert(dump.includes('内部资料') && dump.includes('docx-watermark-text'), 'missing text watermark');
  assert(dump.includes('assets/media/image1.png') && dump.includes('docx-watermark-pic'), 'missing picture watermark Image');
  const lastBlock = JSON.stringify(doc.blocks[doc.blocks.length - 1]);
  assert(!lastBlock.includes('docx-section') && !lastBlock.includes('docx-watermark'), 'cutoff section must not carry watermark');
  return { exit: r.status, detail: 'bg+2col+3colGrid+colBreak+pgBorders+textWm+picWm+cutoff' };
});

runCase('TABLE-EXT-01-borders-shading-vdir-spacers-float', (job) => {
  const mkCell = (txt) => [['', [], []], { t: 'AlignDefault' }, 1, 1, txt ? [para({ t: 'Str', c: txt })] : []];
  const mkRow = (cells) => [['', [], []], cells];
  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {
      'docx-style-source': toMeta({
        protocol: 'docx-style-source',
        version: '1.0',
        tables: {
          tbl1: {
            id: 'tbl1',
            w: '0',
            wType: 'auto',
            tblInd: '-284',
            tblBorders: {
              top: { val: 'single', sz: '12', color: 'auto' },
              left: { val: 'single', sz: '12', color: 'auto' },
              bottom: { val: 'single', sz: '12', color: 'auto' },
              right: { val: 'single', sz: '12', color: 'auto' },
              insideH: { val: 'single', sz: '4', color: 'auto' },
              insideV: { val: 'single', sz: '4', color: 'auto' },
            },
            grid: ['2250', '2250', '2250', '2250'],
            rows: [
              {
                height: '1700',
                cantSplit: true,
                cells: [
                  { tcBorders: { tl2br: { val: 'single', sz: '4', color: '000000' } } },
                  { textDirection: 'tbRlV', tcBorders: { bottom: { val: 'double', sz: '6', color: 'C00000' }, right: { val: 'single', sz: '24', color: '00B050' } } },
                  { textDirection: 'tbRl', tcBorders: { left: { val: 'dashed', sz: '4', color: '2E74B5' } } },
                  { textDirection: 'btLr', tcBorders: { top: { val: 'nil' }, right: { val: 'nil' }, bottom: { val: 'nil' }, left: { val: 'nil' } } },
                ],
              },
              {
                gridBefore: '1',
                gridAfter: '1',
                cells: [
                  { shd: { val: 'pct25', color: '2E74B5', fill: 'FFFFFF' }, tcBorders: { top: { val: 'single', sz: '18', color: '2E74B5' } } },
                  { shd: { val: 'horzStripe', color: '9DC3E6', fill: 'DEEAF6' } },
                ],
              },
            ],
          },
          tbl2: {
            id: 'tbl2',
            tblBorders: { insideH: { val: 'single', sz: '8', color: '123ABC' } },
            w: '0',
            wType: 'auto',
            tblpPr: { tblpXSpec: 'right', leftFromText: '180' },
            grid: ['1600', '1600'],
            rows: [
              { cells: [{tcBorders:{right:{val:'single',sz:'32',color:'234567'}}},
                {tcBorders:{left:{val:'double',sz:'8',color:'765432'}}}] },
            ],
          },
        },
      }),
    },
    blocks: [
      {
        t: 'Table',
        c: [
          ['', [], [['data-docx-table-id', 'tbl1']]],
          [null, []],
          [
            [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }],
            [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }],
            [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }],
            [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }],
          ],
          [['', [], []], [mkRow([mkCell('Diag'), mkCell('VertUpright'), mkCell('Vert90'), mkCell('Vert270')])]],
          [[['', [], []], 0, [], [mkRow([mkCell(''), mkCell('Pct25'), mkCell('Stripe'), mkCell('')])]]],
          [['', [], []], []],
        ],
      },
      {
        t: 'Table',
        c: [
          ['', [], [['data-docx-table-id', 'tbl2']]],
          [null, []],
          [
            [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }],
            [{ t: 'AlignDefault' }, { t: 'ColWidthDefault' }],
          ],
          [['', [], []], [mkRow([mkCell('FloatR1'), mkCell('FloatR2')])]],
          [],
          [['', [], []], []],
        ],
      },
    ],
  };
  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);
  const r = runFilter(job, 'source.json', 'normalized.json', []);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const css = metaCss(doc);
  const dump = JSON.stringify(doc.blocks);
  assert(css.includes('#234567') && !css.includes('#765432'), 'heavy single beats light double');
  assert(!css.includes('#123ABC'), 'one row has no inside horizontal edge');
  assert(!css.includes('2.25pt double #C00000') && css.includes('2.25pt solid #2E74B5'), `equal weight 6x3 and 18x1 selects single: ${css}`);
  assert(css.includes('3pt solid #00B050') && !css.includes('dashed #2E74B5'), `green 3pt wins blue dashed: ${css}`);
  assert(css.includes('linear-gradient(to top right'), `tl2br diagonal CSS missing: ${css}`);
  assert(css.includes('#CBDCED'), `pct25 blend missing: ${css}`);
  assert(css.includes('repeating-linear-gradient(180deg'), `horzStripe gradient missing: ${css}`);
  assert(css.includes('break-inside:avoid'), `cantSplit missing: ${css}`);
  assert(css.includes('height:85pt'), `row height 85pt missing: ${css}`);
  assert(css.includes('writing-mode:vertical-rl') && css.includes('text-orientation:upright') && css.includes('text-orientation:sideways'), `vertical writing-mode missing: ${css}`);
  assert(css.includes('float:right') && css.includes('margin-left:0'), `float right and negative indent clamp missing: ${css}`);
  assert(dump.includes('docx-tc-vdir') && dump.includes('docx-tc-spacer'), `btLr wrapper or spacer missing`);
  return { exit: r.status, detail: 'conflict+diag+pct25+stripe+cantSplit+height+vdir+spacers+float+negInd' };
});

runCase('DRAWING-C08-01-pic-shapes-group-smartart-wordart-vml', (job) => {
  const imgNode = (srcPath, extraAttrs = []) => ({
    t: 'Image',
    c: [
      ['', [], [['width', '100pt'], ['height', '75pt'], ...extraAttrs]],
      [],
      [srcPath, ''],
    ],
  });
  const drawingObj = (did, children = []) => ({
    t: 'Span',
    c: [['', ['docx-drawing-obj'], [['data-docx-drawing-id', did]]], children],
  });
  const txbxP = (txt) => ({
    t: 'Span',
    c: [['', ['docx-txbx-p'], []], [{ t: 'Str', c: txt }]],
  });

  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {
      'docx-preserve-color': metaBool(true),
      'docx-preserve-font': metaBool(true),
      'docx-style-source': toMeta({
        protocol: 'docx-style-source',
        version: '1.0',
        theme: {
          'color-scheme': [
            { slot: 'accent1', srgb: '156082' },
            { slot: 'lt1', srgb: 'FFFFFF' },
          ],
        },
        drawings: {
          d1: {
            kind: 'picture',
            placement: 'inline',
            cx: '1440180',
            cy: '1080135',
            srcRect: { l: '10000', t: '10000', r: '25000', b: '5000' },
            ln: { w: '12700', fill: { type: 'solid', color: { kind: 'srgb', val: '404040' } } },
            xfrm: { rot: '5400000', flipH: '1' },
          },
          d2: {
            kind: 'picture',
            placement: 'anchor',
            cx: '1080135',
            cy: '1080135',
            positionH: { relativeFrom: 'column', align: 'left' },
            wrap: {
              type: 'tight',
              polygon: [{ x: '0', y: '0' }, { x: '21600', y: '10800' }, { x: '0', y: '21600' }],
            },
          },
          d3: {
            kind: 'picture',
            placement: 'anchor',
            cx: '1080135',
            cy: '762000',
            behindDoc: '1',
            positionH: { relativeFrom: 'column', posOffset: '1440000' },
            positionV: { relativeFrom: 'paragraph', posOffset: '0' },
            wrap: { type: 'none' },
          },
          d4: {
            kind: 'shape',
            placement: 'inline',
            cx: '1080000',
            cy: '720000',
            prstGeom: 'star5',
            fill: { type: 'solid', color: { kind: 'srgb', val: 'FFC000' } },
            ln: { w: '57150', cmpd: 'dbl', fill: { type: 'solid', color: { kind: 'srgb', val: '7F6000' } } },
            outerShdw: { blurRad: '38100', dist: '25400', dir: '2700000', color: { kind: 'srgb', val: '000000' } },
          },
          d5: {
            kind: 'shape',
            placement: 'inline',
            cx: '1080000',
            cy: '720000',
            isConnector: true,
            custGeom: [
              {
                w: '100',
                h: '100',
                cmds: [
                  { cmd: 'M', pts: [{ x: '0', y: '50' }] },
                  { cmd: 'L', pts: [{ x: '100', y: '50' }] },
                  { cmd: 'Z' },
                ],
              },
            ],
            ln: {
              w: '19050',
              prstDash: 'dash',
              headEnd: { type: 'oval' },
              tailEnd: { type: 'triangle' },
              fill: { type: 'solid', color: { kind: 'srgb', val: '385723' } },
            },
          },
          d6: {
            kind: 'group',
            placement: 'inline',
            cx: '2540000',
            cy: '1270000',
            xfrm: { offX: '0', offY: '0', extCx: '2540000', extCy: '1270000', chOffX: '0', chOffY: '0', chExtCx: '2540000', chExtCy: '1270000' },
            children: [
              {
                childKind: 'group',
                xfrm: { offX: '0', offY: '0', extCx: '1270000', extCy: '635000', chOffX: '0', chOffY: '0', chExtCx: '1270000', chExtCy: '635000' },
                children: [
                  {
                    childKind: 'shape',
                    prstGeom: 'rightArrow',
                    xfrm: { offX: '0', offY: '0', extCx: '1270000', extCy: '635000' },
                    fill: { type: 'solid', color: { kind: 'srgb', val: '70AD47' } },
                    textParas: [{ jc: 'ctr', runs: [{ text: '嵌套组合', sz: '18', color: 'FFFFFF' }] }],
                  },
                ],
              },
              {
                childKind: 'pic',
                picIdx: '0',
                xfrm: { offX: '1270000', offY: '0', extCx: '1270000', extCy: '1270000' },
              },
            ],
          },
          d7: {
            kind: 'canvas',
            placement: 'inline',
            cx: '2540000',
            cy: '1270000',
            bg: { type: 'solid', color: { kind: 'srgb', val: 'F2F2F2' } },
            wholeLn: { w: '9525', fill: { type: 'solid', color: { kind: 'srgb', val: '808080' } } },
            children: [
              ...['bentConnector2', 'curvedConnector2'].map(prstGeom => ({
                childKind: 'shape', prstGeom,
                xfrm: { offX: '0', offY: '0', extCx: '1270000', extCy: '762000' },
              })),
              {
                childKind: 'shape',
                prstGeom: 'roundRect',
                xfrm: { offX: '127000', offY: '127000', extCx: '1000000', extCy: '500000' },
                fill: { type: 'solid', color: { kind: 'srgb', val: '4472C4' } },
                textParas: [{ jc: 'ctr', runs: [{ text: '处理', sz: '20', color: 'FFFFFF' }] }],
              },
            ],
          },
          d8: {
            kind: 'smartart',
            placement: 'inline',
            cx: '5397500',
            cy: '1428750',
            colorLabels: [{ name: 'node1', fill: { kind: 'scheme', val: 'accent1' }, txFill: { kind: 'scheme', val: 'lt1' } }],
            shapes: [
              {
                xfrm: { offX: '0', offY: '0', extCx: '1270000', extCy: '635000' },
                custGeom: [{ cmds: [
                  { cmd: 'M', pts: [{ x: '0', y: '0' }] },
                  { cmd: 'L', pts: [{ x: '1270000', y: '635000' }] },
                ] }],
              },
              {
                prstGeom: 'rect',
                xfrm: { offX: '0', offY: '0', extCx: '1500000', extCy: '500000' },
                textParas: [{ jc: 'ctr', runs: [{ text: '需求', sz100: '3600' }] }],
              },
              {
                prstGeom: 'rect',
                xfrm: { offX: '1700000', offY: '0', extCx: '1500000', extCy: '1000000' },
                textParas: [{ jc: 'ctr', runs: [{ text: '设计', sz100: '3600' }] }],
              },
            ],
          },
          d9: {
            kind: 'wordart',
            placement: 'inline',
            cx: '3302000',
            cy: '762000',
            bodyPr: { fromWordArt: '1', prstTxWarp: 'textArchUp' },
            textParas: [
              {
                runs: [
                  {
                    text: '拱形艺术字',
                    sz: '48',
                    textFill: { type: 'solid', color: { kind: 'srgb', val: '2E75B6' } },
                    textOutline: { w: '9525', fill: { type: 'solid', color: { kind: 'srgb', val: '1F4E79' } } },
                    textShadow: { blurRad: '38100', dist: '25400', dir: '2700000' },
                  },
                ],
              },
            ],
          },
          d10: {
            kind: 'textbox',
            placement: 'anchor',
            cx: '2514600',
            cy: '1080000',
            txbxId: '1',
            fill: { type: 'none' },
            ln: { w: '12700', fill: { type: 'solid', color: { kind: 'srgb', val: '2E75B6' } } },
            wrap: { type: 'topAndBottom' },
            textParas: [{ jc: 'left', runs: [{ text: 'First box text continues cleanly into the second box.' }] }],
          },
          d11: {
            kind: 'textbox',
            placement: 'anchor',
            cx: '2514600',
            cy: '1080000',
            linkedTxbx: { id: '1', seq: '1' },
            fill: { type: 'none' },
            ln: { w: '12700', fill: { type: 'solid', color: { kind: 'srgb', val: '2E75B6' } } },
            wrap: { type: 'topAndBottom' },
          },
          d12: {
            kind: 'vml',
            vmlTag: 'roundrect',
            arcsize: '13107f',
            fillcolor: '#fff2cc',
            strokecolor: '#bf9000',
            strokeweight: '1pt',
            style: { width: '126pt', height: '60pt' },
            w10Wrap: { type: 'square' },
            vShadow: { on: 't', color: '#7f7f7f' },
            textParas: [{ jc: 'center', runs: [{ text: '浮动圆角矩形' }] }],
          },
          d13: {
            kind: 'vml',
            vmlTag: 'oval',
            fillcolor: '#f4b183',
            strokecolor: '#843c0c',
            strokeweight: '1pt',
            style: { width: '90pt', height: '54pt' },
            vFill: { type: 'gradient', color2: '#fbe5d6', angle: '-90' },
          },
          d14: {
            kind: 'vml',
            vmlTag: 'shape',
            coordsize: '21600,21600',
            path: 'm10800,l21600,21600,,21600,10800,xe',
            fillcolor: '#a9d18e',
            strokecolor: '#375623',
            strokeweight: '1pt',
            style: { width: '60pt', height: '54pt' },
          },
          d15: {
            kind: 'vml',
            vmlTag: 'line',
            from: '0,0',
            to: '100pt,30pt',
            strokecolor: '#7030a0',
            strokeweight: '2pt',
            vStroke: { dashstyle: 'dash', endarrow: 'block' },
          },
        },
      }),
    },
    blocks: [
      para(
        imgNode('media/image1.png', [['data-docx-drawing-id', 'd1']]),
        imgNode('media/image2.png', [['data-docx-drawing-id', 'd2']]),
        imgNode('media/image3.png', [['data-docx-drawing-id', 'd3']]),
        { t: 'Str', c: 'WrapText' },
      ),
      para(drawingObj('d4'), drawingObj('d5')),
      para(drawingObj('d6', [imgNode('media/image2.png', [['data-docx-pic-idx', '0']])]), drawingObj('d7')),
      para(drawingObj('d8'), drawingObj('d9')),
      para(drawingObj('d10', [txbxP('First box text continues cleanly into the second box.')]), drawingObj('d11')),
      para(
        drawingObj('d12', [txbxP('浮动圆角矩形')]),
        drawingObj('d13'),
        drawingObj('d14'),
        drawingObj('d15'),
        { t: 'Str', c: 'VMLText' },
      ),
    ],
  };

  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);
  const r = runFilter(job, 'source.json', 'normalized.json', []);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const dump = JSON.stringify(doc.blocks);
  assert(dump.includes('width:133.333%;height:75%;flex-shrink:0') && dump.includes('aspect-ratio:'), 'transformed crop must shrink with its rotated envelope');
  assert(dump.includes('docx-img-crop') && dump.includes('docx-img-xfrm'), 'crop/xfrm wrappers missing');
  assert(dump.includes('flex-shrink:0;max-width:none;transform:rotate(90deg) scale(-1,1)'), `rot+flipH transform/flex-shrink missing: ${dump}`);
  assert(dump.includes('shape-outside:polygon(') && dump.includes('docx-wrap-left'), `tight wrap polygon missing`);
  assert(dump.includes('docx-wrap-none-host') && dump.includes('z-index:0'), `wrapNone behindDoc overlay missing`);
  assert(dump.includes('stroke-linejoin=\\"miter\\"') && dump.includes('feDropShadow'), `double border / shadow SVG missing`);
  assert(dump.includes('marker-start=\\"url(#d5-mh-1)\\"') && dump.includes('marker-end=\\"url(#d5-mt-2)\\"'), `connector markers missing`);
  assert(dump.includes('M 0,0 L 100,0 L 100,60') && dump.includes('M 0,0 C 50,0 100,30 100,60'), 'two-segment connector geometry');
  assert(dump.includes('docx-drawing-composite') && dump.includes('嵌套组合') && dump.includes('media/image2.png'), `nested group / embedded pic missing`);
  assert(dump.includes('处理') && dump.includes('#F2F2F2'), `canvas missing`);
  assert(dump.includes('15.748pt'), 'SmartArt label exceeds half-height node');
  assert(dump.includes('M 0,0 L 100,50'), 'SmartArt path lost implicit viewport');
  assert(dump.includes('需求') && dump.includes('设计') && dump.includes('#156082'), `SmartArt shapes/theme accent1 missing`);
  assert(dump.includes('-27 -27 314 114'), 'arch needs headroom for the top of the text');
  assert(dump.includes('<textPath href=\\"#d9-arch-'), `WordArt textArchUp textPath missing`);
  assert(dump.includes('docx-txbx-linked') && dump.includes('First box') && dump.includes('second box.'), `linked textbox merge/split missing`);
  assert(dump.includes('docx-vml-box') && dump.includes('text-align:center;') && dump.includes('box-shadow:3pt 3pt 0 #7F7F7F'), `VML centered roundrect missing`);
  assert(dump.includes('d13-vgrad-1') && dump.includes('#FBE5D6') && dump.includes('#F4B183'), `VML gradient oval missing`);
  assert(dump.includes('M 30,0 L 60,54 L 0,54 L 30,0 Z'), `VML triangle path with omitted 0 coords failed: ${dump}`);
  assert(dump.includes('docx-vml-line') && dump.includes('marker-end=\\"url(#d15-mt-1)\\"'), `VML dashed arrow line missing`);
  return { exit: r.status, detail: 'pic+crop+xfrm+wrap+shapes+nestedGroup+canvas+smartart+wordart+linkedTxbx+vml' };
});

runCase('CHART-C09-01-bar-line-combo-pie-doughnut-scatter', (job) => {
  const drawingObj = (did, ctxId) => ({
    t: 'Span',
    c: [['', ['docx-drawing-obj'], [['data-docx-drawing-id', did], ...(ctxId ? [['data-docx-context', ctxId]] : [])]], []],
  });
  const srgb = (v) => ({ type: 'solid', color: { kind: 'srgb', val: v } });
  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {
      'docx-preserve-color': metaBool(true),
      'docx-preserve-font': metaBool(true),
      'docx-style-source': toMeta({
        protocol: 'docx-style-source',
        version: '1.0',
        contexts: {
          ctx1: { part: 'document', pPr: { jc: 'center', spacing: { after: '240' } } },
        },
        drawings: {
          c1: {
            kind: 'chart',
            placement: 'inline',
            cx: '5400000',
            cy: '2592000',
            title: { text: '各地区季度销售额（万元）', sz100: '1400', bold: '0' },
            chartSpPr: { fill: srgb('FFFFFF'), ln: { w: '9525', fill: srgb('D9D9D9') } },
            legend: { pos: 'b' },
            plots: [{
              plotType: 'barChart',
              barDir: 'col',
              grouping: 'clustered',
              gapWidth: '150',
              overlap: '-27',
              axIds: ['1', '2'],
              series: [
                { idx: '0', name: '华东', spPr: { fill: srgb('4472C4') }, cats: ['第一季度', '第二季度'], vals: ['120', '170'] },
                { idx: '1', name: '华南', spPr: { fill: srgb('ED7D31') }, cats: ['第一季度', '第二季度'], vals: ['95', '128'] },
              ],
            }],
            axes: [
              { axisType: 'catAx', axId: '1', axPos: 'b', delete: '0', orientation: 'minMax' },
              { axisType: 'valAx', axId: '2', axPos: 'l', delete: '0', orientation: 'minMax', majorGridlines: { show: true } },
            ],
          },
          c2: {
            kind: 'chart',
            placement: 'inline',
            cx: '5400000',
            cy: '2592000',
            title: { text: '销售额与增长率', sz100: '1400' },
            legend: { pos: 'b' },
            plots: [
              {
                plotType: 'barChart',
                barDir: 'col',
                grouping: 'clustered',
                axIds: ['1', '2'],
                series: [{ idx: '0', name: '销售额', spPr: { fill: srgb('4472C4') }, cats: ['Q1', 'Q2'], vals: ['120', '170'] }],
              },
              {
                plotType: 'lineChart',
                grouping: 'standard',
                marker: '1',
                axIds: ['3', '4'],
                series: [{
                  idx: '1',
                  name: '同比增长率',
                  spPr: { ln: { w: '28575', prstDash: 'dash', fill: srgb('ED7D31') } },
                  marker: { symbol: 'diamond', size: '6', spPr: { fill: srgb('ED7D31') } },
                  cats: ['Q1', 'Q2'],
                  vals: ['0.08', '0.15'],
                }],
              },
            ],
            axes: [
              { axisType: 'catAx', axId: '1', axPos: 'b', delete: '0' },
              { axisType: 'valAx', axId: '2', axPos: 'l', delete: '0', title: { text: '销售额（万元）', rot: '-5400000' }, majorGridlines: { show: true } },
              { axisType: 'catAx', axId: '3', axPos: 'b', delete: '1' },
              { axisType: 'valAx', axId: '4', axPos: 'r', delete: '0', numFmt: '0%', title: { text: '增长率', rot: '-5400000' } },
            ],
          },
          c3: {
            kind: 'chart',
            placement: 'inline',
            cx: '5400000',
            cy: '2592000',
            title: { text: '产品销售占比（圆环）', sz100: '1400' },
            legend: { pos: 'r' },
            plots: [{
              plotType: 'doughnutChart',
              firstSliceAng: '0',
              holeSize: '50',
              series: [{
                idx: '0',
                dPts: [
                  { idx: '0', spPr: { fill: srgb('4472C4'), ln: { w: '19050', fill: srgb('FFFFFF') } } },
                  { idx: '1', spPr: { fill: srgb('ED7D31'), ln: { w: '19050', fill: srgb('FFFFFF') } } },
                ],
                dLbls: { showLeaderLines: '1', showCatName: '1', showPercent: '1', separator: '：', numFmt: '0%' },
                cats: ['产品甲', '产品乙'],
                vals: ['60', '40'],
              }],
            }],
          },
          c4: {
            kind: 'chart',
            placement: 'inline',
            cx: '5400000',
            cy: '2592000',
            title: { text: '投入与产出', sz100: '1400' },
            legend: { pos: 'b' },
            plots: [{
              plotType: 'scatterChart',
              scatterStyle: 'lineMarker',
              axIds: ['1', '2'],
              series: [
                {
                  idx: '0',
                  name: '观测值',
                  spPr: { ln: { w: '25400', fill: { type: 'none' } } },
                  marker: { symbol: 'circle', size: '6', spPr: { fill: srgb('4472C4') } },
                  xVals: ['1', '2.5', '7.5'],
                  yVals: ['2.1', '3.4', '9.6'],
                },
                {
                  idx: '1',
                  name: '拟合线',
                  smooth: '1',
                  spPr: { ln: { w: '22225', fill: srgb('ED7D31') } },
                  marker: { symbol: 'none' },
                  xVals: ['1', '2.5', '7.5'],
                  yVals: ['2.38', '3.85', '8.75'],
                },
              ],
            }],
            axes: [
              { axisType: 'valAx', axId: '1', axPos: 'b', delete: '0' },
              { axisType: 'valAx', axId: '2', axPos: 'l', delete: '0', majorGridlines: { show: true } },
            ],
          },
        },
      }),
    },
    blocks: [
      para(drawingObj('c1', 'ctx1')),
      para(drawingObj('c2', 'ctx1')),
      para(drawingObj('c3', 'ctx1')),
      para(drawingObj('c4', 'ctx1')),
    ],
  };

  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);
  const r = runFilter(job, 'source.json', 'normalized.json', []);
  assert(r.status === 0, `exit ${r.status} stderr=${r.stderr}`);
  const doc = loadJson(path.join(job, 'normalized.json'));
  const dump = JSON.stringify(doc.blocks);
  assert(dump.includes('docx-chart-svg') && dump.includes('各地区季度销售额（万元）') && dump.includes('#4472C4') && dump.includes('#D9D9D9'), 'clustered bar chart SVG/gridlines missing');
  assert(dump.includes('销售额与增长率') && dump.includes('stroke-dasharray=') && dump.includes('16%') && dump.includes('rotate(-90'), 'combo dual-axis chart features missing');
  assert((dump.match(/#767676/g) || []).length === 2, 'two ring label leaders');
  assert(dump.includes('产品销售占比（圆环）') && dump.includes('产品甲：60%') && dump.includes('A '), 'doughnut chart slices/labels missing');
  assert(dump.includes('投入与产出') && dump.includes('<circle ') && dump.includes(' C ') && dump.includes('拟合线'), 'scatter chart markers/smooth curve missing');
  const cssTxt = metaCss(doc);
  assert(/text-align\s*:\s*center/.test(cssTxt), `chart host paragraph center alignment missing in css: ${cssTxt}`);
  return { exit: r.status, detail: 'clusteredBar+dualAxisCombo+doughnut+scatterSmooth+hostCenter' };
});

runCase('FIELDS-C10-01-reflow-and-preserve', (job) => {
  const run = (ctxId, text, extra = {}) =>
    span(text, { 'data-docx-rid': `r-${ctxId}`, 'data-docx-part': 'document', 'data-docx-context': ctxId, ...extra });
  const mkFieldSpan = (cls, kind, instr, children) => ({
    t: 'Span',
    c: [['', [cls], [['data-docx-field', kind], ['data-docx-field-instr', instr]]], children],
  });
  const mkLink = (attr, children, href, title = '') => ({
    t: 'Link',
    c: [attr, children, [href, title]],
  });
  const mkTocLine = (ctxId, label, target, pageText) => ({
    t: 'Para',
    c: [mkFieldSpan('docx-field-toc', 'TOC', 'TOC \\o "1-3" \\h \\z \\u', [
      mkLink(['', [], []], [
        run(ctxId, label),
        run(ctxId, "HiddenTocSecret", {"data-docx-web-hidden":"true"}),
        { t: 'Space' },
        {
          t: 'Span',
          c: [['', ['docx-source-run'], [['data-docx-rid', 'rwh'], ['data-docx-part', 'document'], ['data-docx-context', ctxId], ['data-docx-web-hidden', 'true']]], [{
            t: 'Span',
            c: [['', ['docx-tab'], []], []],
          }]],
        },
        mkLink(['', ['docx-field', 'docx-field-pageref'], [['data-docx-field', 'PAGEREF'], ['data-docx-ref-target', target]]], [run(ctxId, pageText, {'data-docx-web-hidden':'true'})], `#${target}`),
      ], `#${target}`),
    ])],
  });
  const mkIndexLine = (ctxId, term, pages) => ({
    t: 'Para',
    c: [mkFieldSpan('docx-field-index', 'INDEX', 'INDEX \\e "\\t" \\z "2052"', [
      run(ctxId, term),
      { t: 'Span', c: [['', ['docx-tab'], []], []] },
      run(ctxId, pages),
    ])],
  });

  const src = {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: {
      'docx-preserve-font': metaBool(true),
      'docx-preserve-color': metaBool(true),
      'docx-preserve-size': metaBool(true),
      'docx-preserve-highlight': metaBool(true),
      'docx-size-mode': metaString('relative'),
      'docx-scale-profile': metaString('container-em'),
      'docx-input-filename': metaString('C10-unit.docx'),
      'docx-style-source': toMeta({
        protocol: 'docx-style-source',
        version: '1.0',
        theme: {
          'color-scheme': [
            { slot: 'hlink', srgb: '467886' },
          ],
        },
        settings: {
          docVars: { ProjectCode: 'QK-2026-001' },
        },
        'doc-props': {
          title: '域与引用探针',
          subject: 'DOCX 兼容性测评',
          creator: 'docx-bench',
          keywords: '域; 引用',
        },
        styles: [
          { id: 'TOC1', name: 'toc 1', pPr: { tabs: [{ val: 'right', leader: 'dot', pos: '9026' }] } },
          { id: 'TOC2', name: 'toc 2', pPr: { ind: { leftChars: '200' }, tabs: [{ val: 'right', leader: 'dot', pos: '9026' }] } },
          { id: '10', name: 'index 1', pPr: { tabs: [{ val: 'right', leader: 'dot', pos: '9026' }] } },
          { id: '20', name: 'index 2', pPr: { ind: { leftChars: '200' }, tabs: [{ val: 'right', leader: 'dot', pos: '9026' }] } },
        ],
        contexts: {
          c_toc1: { pStyle: 'TOC1', pPr: { tabs: [{ val: 'right', leader: 'dot', pos: '9026' }] } },
          c_toc2: { pStyle: 'TOC2', pPr: { ind: { leftChars: '200' }, tabs: [{ val: 'right', leader: 'dot', pos: '9026' }] } },
          c_fig: { pPr: { jc: 'center' } },
          c_body: {},
          c_idx1: { pStyle: '10', pPr: { tabs: [{ val: 'right', leader: 'dot', pos: '9026' }] } },
          c_idx2: { pStyle: '20', pPr: { ind: { leftChars: '200' }, tabs: [{ val: 'right', leader: 'dot', pos: '9026' }] } },
        },
      }),
    },
    blocks: [
      mkTocLine('c_toc1', '1 概述', '概述', '1'),
      mkTocLine('c_toc2', '1.1 目的', '目的', '1'),
      {
        t: 'Figure',
        c: [['', [], []], [null, []], [{
          t: 'Plain',
          c: [{ t: 'Image', c: [['', [], [['data-docx-context', 'c_fig']]], [], ['media/file0.png', '']] }],
        }]],
      },
      para(
        run('c_body', '表格首次出现'),
        { t: 'Span', c: [['', ['indexref'], [['entry', '表格']]], []] },
        { t: 'Span', c: [['插入点书签', ['anchor'], []], []] },
        mkLink(['', ['docx-field', 'docx-field-pageref'], [['data-docx-field', 'PAGEREF'], ['data-docx-ref-target', '概述']]], [run('c_body', '1')], '#概述'),
        mkFieldSpan('docx-field', 'DOCVARIABLE', 'DOCVARIABLE ProjectCode', []),
        mkFieldSpan('docx-field', 'FILENAME', 'FILENAME', []),
        mkFieldSpan('docx-field', 'PAGE', 'PAGE', [run('c_body', '5')]),
        mkFieldSpan('docx-field', 'MERGEFIELD', 'MERGEFIELD 收件人', [run('c_body', '«收件人»')]),
      ),
      para(
        run('c_body', '域与表格二次'),
        { t: 'Span', c: [['', ['indexref'], [['entry', '域']]], []] },
        { t: 'Span', c: [['', ['indexref'], [['entry', '域:计算域']]], []] },
        { t: 'Span', c: [['', ['indexref'], [['entry', '表格']]], []] },
      ),
      mkIndexLine('c_idx1', '表格', '2, 6'),
      mkIndexLine('c_idx1', '域', '5'),
      mkIndexLine('c_idx2', '计算域', '6'),
    ],
  };

  fs.writeFileSync(path.join(job, 'source.json'), `${JSON.stringify(src)}\n`);

  // 1. Default reflow mode
  const rReflow = runFilter(job, 'source.json', 'norm-reflow.json', ['-M', 'docx-field-page-mode=reflow']);
  assert(rReflow.status === 0, `reflow exit ${rReflow.status} stderr=${rReflow.stderr}`);
  const dReflow = loadJson(path.join(job, 'norm-reflow.json'));
  const dumpR = JSON.stringify(dReflow.blocks);
  assert(dumpR.includes('docx-toc-entry') && !dumpR.includes('docx-toc-leader-link'), 'reflow TOC should hide \\z dot leaders & page numbers');
  assert(dumpR.includes('docx-fig-center'), 'figure center class missing');
  assert(dumpR.includes('插入点书签'), 'empty bookmark missing');
  assert(dumpR.includes('QK-2026-001') && dumpR.includes('C10-unit.docx'), 'dirty DOCVARIABLE/FILENAME fallback failed');
  assert(dumpR.includes('docx-field-mergefield') && dumpR.includes('docx-field-print-snapshot'), 'reflow field classes missing');
  assert(dumpR.includes('docx-index-ref') && dumpR.includes('[1]') && dumpR.includes('[2]') && dumpR.includes('#docx-xe-1') && dumpR.includes('#docx-xe-4'), 'reflow INDEX [1],[2] links missing');
  assert(dumpR.includes('#docx-xe-3'), 'INDEX level-2 域:计算域 link missing');
  assert(dReflow.meta && dReflow.meta.author && dReflow.meta.subject, 'doc-props metadata propagation missing');
  const cssR = metaCss(dReflow);
  assert(/467886/i.test(cssR), `theme hyperlink color missing in css: ${cssR}`);

  // 2. Preserve mode
  const rPres = runFilter(job, 'source.json', 'norm-preserve.json', ['-M', 'docx-field-page-mode=preserve']);
  assert(rPres.status === 0, `preserve exit ${rPres.status} stderr=${rPres.stderr}`);
  const dPres = loadJson(path.join(job, 'norm-preserve.json'));
  const dumpP = JSON.stringify(dPres.blocks);
  assert(!dumpR.includes('HiddenTocSecret') && !dumpP.includes('HiddenTocSecret'), 'web-hidden text leaked');
  assert(dumpP.includes('docx-toc-leader-link') && dumpP.includes('docx-tab-leader-dot'), 'preserve TOC leader link missing');
  assert(!dumpP.includes('docx-field-mergefield') && !dumpP.includes('docx-field-print-snapshot'), 'preserve mode should not emit reflow-only pill/snapshot classes');
  assert(dumpP.includes('#docx-xe-1') && dumpP.includes('"2"') && dumpP.includes('"6"'), 'preserve INDEX clickable page numbers missing');

  return { exit: 0, detail: 'reflow(TOC-z+INDEX-[1][2]+dirty-eval+figCenter)+preserve(leaderLink+clickablePages)' };
});

const failed = results.filter((x) => !x.ok);
console.log('---');
console.log(`${results.length - failed.length}/${results.length} probes passed`);
process.exit(failed.length ? 1 : 0);
