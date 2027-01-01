// Build a hand-written enriched Pandoc JSON AST from fixture-design expected.json.
// Used for L2/L3 Lua assertions when the Reader patch is not in dist/pandoc.wasm.

function metaString(s) {
  return { t: 'MetaString', c: String(s) };
}

function metaMap(fields) {
  const c = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if (v == null) continue;
    if (typeof v === 'object' && !Array.isArray(v) && v.t == null) {
      c[k] = metaMap(v);
    } else {
      c[k] = metaString(v);
    }
  }
  return { t: 'MetaMap', c };
}

function attrsFromExpect(ex) {
  const attrs = {};
  const put = (k, v) => {
    if (v != null && v !== '') attrs[k] = String(v);
  };
  put('data-docx-size-hp', ex.sourceSizeHalfPoints);
  put('data-docx-size-cs-hp', ex.sourceSizeCsHalfPoints);
  put('data-docx-color', ex.sourceColorVal);
  put('data-docx-color-theme', ex.sourceThemeColor);
  put('data-docx-color-tint', ex.sourceThemeTint);
  put('data-docx-color-shade', ex.sourceThemeShade);
  put('data-docx-font-ascii', ex.sourceFontAscii);
  put('data-docx-font-hAnsi', ex.sourceFontHAnsi);
  put('data-docx-font-eastAsia', ex.sourceFontEastAsia);
  put('data-docx-font-cs', ex.sourceFontCs);
  put('data-docx-highlight', ex.sourceHighlight);
  put('data-docx-rstyle', ex.sourceRStyle);
  if (ex.sourceColorAuto === true || ex.sourceColorVal === 'auto') {
    attrs['data-docx-color-auto'] = 'true';
  }
  return attrs;
}

function spanRun(text, attrs) {
  const kv = Object.entries(attrs).map(([k, v]) => [k, String(v)]);
  return {
    t: 'Span',
    c: [
      ['', ['docx-source-run'], kv],
      [{ t: 'Str', c: String(text ?? '') }],
    ],
  };
}

function rPrFromProvenance(prov) {
  const rPr = {};
  if (!prov || typeof prov !== 'object') return rPr;
  for (const [prop, info] of Object.entries(prov)) {
    if (!info || info.layer !== 'docDefaults') continue;
    const v = info.sourceValue;
    if (v == null) continue;
    if (prop === 'size') rPr.sz = String(v);
    else if (prop === 'font') rPr.ascii = String(v);
    else if (prop === 'color') rPr.color = String(v);
  }
  return rPr;
}

export function canSynthesize(spec) {
  if (!spec || typeof spec !== 'object') return false;
  const layer = String(spec.layer || '');
  if (!/L2|L3/.test(layer)) return false;
  const ex = spec.expect || {};
  const by = spec.expectByObjectId || {};
  const has =
    ex.sourceSizeHalfPoints
    || ex.sourceColorVal
    || ex.sourceThemeColor
    || ex.sourceFontAscii
    || ex.sourceFontEastAsia
    || ex.effectiveSizePt
    || ex.effectiveColorRgb
    || Object.keys(by).length > 0;
  return Boolean(has);
}

export function synthesizeAstFromExpected(spec) {
  const ex = spec.expect || {};
  const protocol = {
    protocol: 'docx-style-source',
    version: '1.0',
  };

  const ddRpr = rPrFromProvenance(ex.provenance);
  if (Object.keys(ddRpr).length) {
    protocol.docDefaults = { rPr: ddRpr };
  }

  if (ex.sourceThemeRgb && ex.sourceThemeColor) {
    protocol.theme = {
      colors: { [ex.sourceThemeColor]: String(ex.sourceThemeRgb) },
    };
  }

  const objects = spec.expectByObjectId
    ? Object.entries(spec.expectByObjectId)
    : [[spec.selector?.sourceObjectId || 'run', ex]];

  const inlines = [];
  for (const [oid, oex] of objects) {
    const merged = { ...ex, ...oex };
    const text = merged.text || ex.text || oid;
    const attrs = attrsFromExpect(merged);
    attrs['data-docx-rid'] = oid;
    attrs['data-docx-context'] = 'ctx1';
    inlines.push(spanRun(text, attrs));
  }

  let blocks;
  if (ex.semanticType === 'Header') {
    blocks = [{
      t: 'Header',
      c: [Number(ex.headingLevel) || 1, ['', [], []], inlines],
    }];
  } else {
    blocks = [{ t: 'Para', c: inlines }];
  }

  return {
    'pandoc-api-version': [1, 23, 1, 2],
    meta: { 'docx-style-source': metaMap(protocol) },
    blocks,
  };
}

export function guestArgsFromSpec(spec) {
  const args = [
    '-M', 'docx-preserve-font=true',
    '-M', 'docx-preserve-color=true',
    '-M', 'docx-preserve-size=true',
    '-M', 'docx-preserve-highlight=true',
  ];
  const profile = spec.profile || 'root-rem';
  if (profile === 'root-rem' || profile === 'container-em') {
    args.push('-M', `docx-scale-profile=${profile}`);
  }
  if (spec.baseSizePt != null) {
    args.push('-M', `docx-base-size=${spec.baseSizePt}pt`);
  }
  if (spec.expect && spec.expect.sizeMode) {
    args.push('-M', `docx-size-mode=${spec.expect.sizeMode}`);
  }
  return args;
}
