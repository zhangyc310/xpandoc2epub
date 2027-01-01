#!/usr/bin/env node
/**
 * Synthetic OOXML fixture factory for xpandoc P0 tests.
 *
 * Expected values are authored from fixture design, ISO half-point arithmetic,
 * style-hierarchy tables in docs/ooxml-rules.md, and the two cited theme
 * tint/shade goldens. This script does not run pandoc, Lua, or the production
 * resolver.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipDeflate } from './lib/zip-minimal.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIX_DIR = path.join(ROOT, 'tests', 'fixtures');
const EXP_DIR = path.join(ROOT, 'tests', 'expected');

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pkgRel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  cp: 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties',
  dc: 'http://purl.org/dc/elements/1.1/',
  dcterms: 'http://purl.org/dc/terms/',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance',
  cust: 'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties',
  vt: 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes',
  ep: 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties',
};

const REL = {
  officeDocument: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  styles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  numbering: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering',
  settings: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings',
  footnotes: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes',
  endnotes: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  font: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font',
  hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
  oleObject: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject',
  header: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header',
  footer: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer',
  core: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  custom: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties',
  app: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
};

const CT = {
  document: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  styles: 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
  theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
  numbering: 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
  settings: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
  footnotes: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
  endnotes: 'application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml',
  header: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
  footer: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
  font: 'application/vnd.openxmlformats-officedocument.wordprocessingml.fontData',
  core: 'application/vnd.openxmlformats-package.core-properties+xml',
  custom: 'application/vnd.openxmlformats-officedocument.custom-properties+xml',
  app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
};

const PNG_1x1_RED = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);

const L1_NO_CSS = {
  noEmRemInRawAst: true,
  noBusinessCssInRawAst: true,
  rawAstMustNotContainCssFontSize: true,
};

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hpToPt(halfPoints) {
  return Number(halfPoints) / 2;
}

function ratio(pt, base) {
  return pt / base;
}

function cssRem(pt, base) {
  const r = ratio(pt, base);
  const s = r.toFixed(6).replace(/\.?0+$/, '');
  return `${s}rem`;
}

function fingerprint(rPr) {
  if (!rPr) return { directRpr: false };
  const fp = { directRpr: true };
  if (rPr.rStyle) fp.rStyle = rPr.rStyle;
  if (rPr.rFonts) {
    for (const k of ['ascii', 'hAnsi', 'eastAsia', 'cs', 'asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'cstheme', 'hint']) {
      if (rPr.rFonts[k] != null) fp[`rFonts.${k}`] = rPr.rFonts[k];
    }
  }
  if (rPr.sz != null) fp['sz.val'] = String(rPr.sz);
  if (rPr.szCs != null) fp['szCs.val'] = String(rPr.szCs);
  if (rPr.color) {
    if (rPr.color.val != null) fp['color.val'] = rPr.color.val;
    if (rPr.color.themeColor) fp['color.themeColor'] = rPr.color.themeColor;
    if (rPr.color.themeTint) fp['color.themeTint'] = rPr.color.themeTint;
    if (rPr.color.themeShade) fp['color.themeShade'] = rPr.color.themeShade;
  }
  if (rPr.highlight != null) fp['highlight.val'] = rPr.highlight;
  if (rPr.shd) {
    if (rPr.shd.val) fp['shd.val'] = rPr.shd.val;
    if (rPr.shd.fill) fp['shd.fill'] = rPr.shd.fill;
    if (rPr.shd.color) fp['shd.color'] = rPr.shd.color;
    if (rPr.shd.themeFill) fp['shd.themeFill'] = rPr.shd.themeFill;
  }
  if (rPr.vertAlign) fp['vertAlign.val'] = rPr.vertAlign;
  if (rPr.b) fp.b = true;
  if (rPr.i) fp.i = true;
  if (rPr.cs) fp.cs = true;
  if (rPr.rtl) fp.rtl = true;
  if (rPr.lang) {
    for (const k of ['val', 'eastAsia', 'bidi']) {
      if (rPr.lang[k]) fp[`lang.${k}`] = rPr.lang[k];
    }
  }
  return fp;
}

function rPrXml(rPr, pfx = 'w') {
  if (!rPr) return '';
  const p = pfx;
  const parts = [];
  if (rPr.rStyle) parts.push(`<${p}:rStyle ${p}:val="${esc(rPr.rStyle)}"/>`);
  if (rPr.rFonts) {
    const a = [];
    for (const k of ['ascii', 'hAnsi', 'eastAsia', 'cs', 'asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'cstheme', 'hint']) {
      if (rPr.rFonts[k] != null) a.push(`${p}:${k}="${esc(rPr.rFonts[k])}"`);
    }
    if (a.length) parts.push(`<${p}:rFonts ${a.join(' ')}/>`);
  }
  if (rPr.b) parts.push(`<${p}:b/>`);
  if (rPr.i) parts.push(`<${p}:i/>`);
  if (rPr.strike) parts.push(`<${p}:strike/>`);
  if (rPr.u) parts.push(`<${p}:u ${p}:val="${esc(rPr.u === true ? 'single' : rPr.u)}"/>`);
  if (rPr.cs) parts.push(`<${p}:cs/>`);
  if (rPr.rtl) parts.push(`<${p}:rtl/>`);
  if (rPr.sz != null) parts.push(`<${p}:sz ${p}:val="${esc(rPr.sz)}"/>`);
  if (rPr.szCs != null) parts.push(`<${p}:szCs ${p}:val="${esc(rPr.szCs)}"/>`);
  if (rPr.color) {
    const a = [];
    if (rPr.color.val != null) a.push(`${p}:val="${esc(rPr.color.val)}"`);
    if (rPr.color.themeColor) a.push(`${p}:themeColor="${esc(rPr.color.themeColor)}"`);
    if (rPr.color.themeTint) a.push(`${p}:themeTint="${esc(rPr.color.themeTint)}"`);
    if (rPr.color.themeShade) a.push(`${p}:themeShade="${esc(rPr.color.themeShade)}"`);
    parts.push(`<${p}:color ${a.join(' ')}/>`);
  }
  if (rPr.highlight != null) parts.push(`<${p}:highlight ${p}:val="${esc(rPr.highlight)}"/>`);
  if (rPr.shd) {
    const a = [];
    if (rPr.shd.val) a.push(`${p}:val="${esc(rPr.shd.val)}"`);
    if (rPr.shd.fill) a.push(`${p}:fill="${esc(rPr.shd.fill)}"`);
    if (rPr.shd.color) a.push(`${p}:color="${esc(rPr.shd.color)}"`);
    if (rPr.shd.themeFill) a.push(`${p}:themeFill="${esc(rPr.shd.themeFill)}"`);
    if (rPr.shd.themeFillTint) a.push(`${p}:themeFillTint="${esc(rPr.shd.themeFillTint)}"`);
    parts.push(`<${p}:shd ${a.join(' ')}/>`);
  }
  if (rPr.vertAlign) parts.push(`<${p}:vertAlign ${p}:val="${esc(rPr.vertAlign)}"/>`);
  if (rPr.lang) {
    const a = [];
    if (rPr.lang.val) a.push(`${p}:val="${esc(rPr.lang.val)}"`);
    if (rPr.lang.eastAsia) a.push(`${p}:eastAsia="${esc(rPr.lang.eastAsia)}"`);
    if (rPr.lang.bidi) a.push(`${p}:bidi="${esc(rPr.lang.bidi)}"`);
    parts.push(`<${p}:lang ${a.join(' ')}/>`);
  }
  if (rPr.vanish) parts.push(`<${p}:vanish/>`);
  return parts.length ? `<${p}:rPr>${parts.join('')}</${p}:rPr>` : '';
}

function pPrXml(pPr, pfx = 'w') {
  if (!pPr) return '';
  const p = pfx;
  const parts = [];
  if (pPr.pStyle) parts.push(`<${p}:pStyle ${p}:val="${esc(pPr.pStyle)}"/>`);
  if (pPr.numPr) {
    parts.push(
      `<${p}:numPr><${p}:ilvl ${p}:val="${esc(pPr.numPr.ilvl)}"/><${p}:numId ${p}:val="${esc(pPr.numPr.numId)}"/></${p}:numPr>`,
    );
  }
  if (pPr.outlineLvl != null) parts.push(`<${p}:outlineLvl ${p}:val="${esc(pPr.outlineLvl)}"/>`);
  if (pPr.markRPr) parts.push(rPrXml(pPr.markRPr, pfx));
  return parts.length ? `<${p}:pPr>${parts.join('')}</${p}:pPr>` : '';
}

function tXml(text, pfx = 'w') {
  const raw = text == null ? '' : String(text);
  const space = /^\s|\s$/.test(raw) || raw.includes('  ') ? ` xml:space="preserve"` : '';
  return `<${pfx}:t${space}>${esc(raw)}</${pfx}:t>`;
}

function runXml(run, pfx = 'w') {
  if (run.xml) return run.xml;
  if (run.footnoteReference != null) {
    return `<${pfx}:r>${rPrXml(run.rPr, pfx)}<${pfx}:footnoteReference ${pfx}:id="${esc(run.footnoteReference)}"/></${pfx}:r>`;
  }
  if (run.endnoteReference != null) {
    return `<${pfx}:r>${rPrXml(run.rPr, pfx)}<${pfx}:endnoteReference ${pfx}:id="${esc(run.endnoteReference)}"/></${pfx}:r>`;
  }
  if (run.delText != null) {
    return `<${pfx}:r>${rPrXml(run.rPr, pfx)}<${pfx}:delText${/^\s|\s$/.test(run.delText) ? ' xml:space="preserve"' : ''}>${esc(run.delText)}</${pfx}:delText></${pfx}:r>`;
  }
  let inner = `<${pfx}:r>${rPrXml(run.rPr, pfx)}${tXml(run.text, pfx)}</${pfx}:r>`;
  if (run.ins) {
    inner = `<${pfx}:ins ${pfx}:author="${esc(run.ins.author || 'tester')}" ${pfx}:date="2020-01-01T00:00:00Z" ${pfx}:id="${esc(run.ins.id || '1')}">${inner}</${pfx}:ins>`;
  }
  if (run.del) {
    inner = `<${pfx}:del ${pfx}:author="${esc(run.del.author || 'tester')}" ${pfx}:date="2020-01-01T00:00:00Z" ${pfx}:id="${esc(run.del.id || '2')}">${inner}</${pfx}:del>`;
  }
  if (run.hyperlink) {
    if (run.hyperlink.anchor) {
      inner = `<${pfx}:hyperlink ${pfx}:anchor="${esc(run.hyperlink.anchor)}">${inner}</${pfx}:hyperlink>`;
    } else if (run.hyperlink.rid) {
      inner = `<${pfx}:hyperlink r:id="${esc(run.hyperlink.rid)}">${inner}</${pfx}:hyperlink>`;
    }
  }
  return inner;
}

function paraXml(para, pfx = 'w') {
  const inner = [];
  if (para.bookmarkStart) {
    inner.push(
      `<${pfx}:bookmarkStart ${pfx}:id="${esc(para.bookmarkStart.id)}" ${pfx}:name="${esc(para.bookmarkStart.name)}"/>`,
    );
  }
  if (para.pPr || para.pStyle || para.markRPr || para.numPr) {
    inner.push(
      pPrXml(
        {
          pStyle: para.pStyle,
          numPr: para.numPr,
          outlineLvl: para.outlineLvl,
          markRPr: para.markRPr,
          ...(para.pPr || {}),
        },
        pfx,
      ),
    );
  }
  for (const run of para.runs || []) inner.push(runXml(run, pfx));
  if (para.math) inner.push(para.math);
  if (para.bookmarkEnd) inner.push(`<${pfx}:bookmarkEnd ${pfx}:id="${esc(para.bookmarkEnd.id)}"/>`);
  if (para.innerXml) inner.push(para.innerXml);
  return `<${pfx}:p>${inner.join('')}</${pfx}:p>`;
}

function tblLookXml(look, pfx = 'w') {
  if (!look) return '';
  const bits = {
    firstRow: 0x0020,
    lastRow: 0x0040,
    firstColumn: 0x0080,
    lastColumn: 0x0100,
    noHBand: 0x0200,
    noVBand: 0x0400,
  };
  let val = 0;
  const a = [];
  for (const [k, bit] of Object.entries(bits)) {
    const on = look[k] ? 1 : 0;
    a.push(`${pfx}:${k}="${on}"`);
    if (on) val |= bit;
  }
  if (look.val) a.push(`${pfx}:val="${esc(look.val)}"`);
  else a.push(`${pfx}:val="${val.toString(16).padStart(4, '0')}"`);
  return `<${pfx}:tblLook ${a.join(' ')}/>`;
}

function cellXml(cell, pfx = 'w') {
  const tcPr = [];
  if (cell.gridSpan) tcPr.push(`<${pfx}:gridSpan ${pfx}:val="${esc(cell.gridSpan)}"/>`);
  if (cell.vMerge) tcPr.push(`<${pfx}:vMerge${cell.vMerge === 'continue' ? '' : ` ${pfx}:val="${esc(cell.vMerge)}"`}/>`);
  const paras = cell.paragraphs || [
    { pStyle: cell.pStyle, runs: cell.runs || [{ text: cell.text || '', rPr: cell.rPr }] },
  ];
  let body = paras.map((p) => paraXml(p, pfx)).join('');
  if (cell.innerXml) body += cell.innerXml;
  return `<${pfx}:tc>${tcPr.length ? `<${pfx}:tcPr>${tcPr.join('')}</${pfx}:tcPr>` : ''}${body}</${pfx}:tc>`;
}

function tableXml(table, pfx = 'w') {
  const grid = (table.cols || []).map((w) => `<${pfx}:gridCol ${pfx}:w="${esc(w)}"/>`).join('');
  const rows = (table.rows || [])
    .map((row) => `<${pfx}:tr>${row.map((c) => cellXml(c, pfx)).join('')}</${pfx}:tr>`)
    .join('');
  const tblPr = [
    table.styleId ? `<${pfx}:tblStyle ${pfx}:val="${esc(table.styleId)}"/>` : '',
    `<${pfx}:tblW ${pfx}:w="0" ${pfx}:type="auto"/>`,
    tblLookXml(table.tblLook, pfx),
  ]
    .filter(Boolean)
    .join('');
  return `<${pfx}:tbl><${pfx}:tblPr>${tblPr}</${pfx}:tblPr><${pfx}:tblGrid>${grid}</${pfx}:tblGrid>${rows}</${pfx}:tbl>`;
}

function documentXml({ paragraphs = [], tables = [], extraBody = '', nsExtra = '', pfx = 'w', mathNs = false, rNs = false } = {}) {
  const p = pfx;
  const ns = [
    `xmlns:${p}="${NS.w}"`,
    mathNs || extraBody.includes('<m:') || extraBody.includes('<m2:') ? `xmlns:m="${NS.m}"` : '',
    rNs || extraBody.includes(' r:id=') || extraBody.includes(' r:embed=') ? `xmlns:r="${NS.r}"` : '',
    nsExtra,
  ]
    .filter(Boolean)
    .join(' ');
  const body = [];
  let pi = 0;
  for (const item of paragraphs) {
    if (item.table) body.push(tableXml(item.table, p));
    else {
      body.push(paraXml(item, p));
      pi += 1;
    }
  }
  for (const t of tables) body.push(tableXml(t, p));
  body.push(extraBody);
  body.push(`<${p}:sectPr/>`);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<${p}:document ${ns}>\n<${p}:body>\n${body.join('\n')}\n</${p}:body>\n</${p}:document>\n`;
}

function styleRprBlock(rPr, pfx) {
  return rPrXml(rPr, pfx);
}

function stylesXml({ docDefaults, styles = [], pfx = 'w' } = {}) {
  const p = pfx;
  const dd = docDefaults
    ? `<${p}:docDefaults><${p}:rPrDefault>${styleRprBlock(docDefaults, p) || `<${p}:rPr/>`}</${p}:rPrDefault><${p}:pPrDefault><${p}:pPr/></${p}:pPrDefault></${p}:docDefaults>`
    : '';
  const blocks = styles.map((st) => {
    const attrs = [`${p}:type="${esc(st.type)}"`, `${p}:styleId="${esc(st.styleId)}"`];
    if (st.default) attrs.push(`${p}:default="1"`);
    if (st.custom) attrs.push(`${p}:customStyle="1"`);
    const inner = [];
    inner.push(`<${p}:name ${p}:val="${esc(st.name || st.styleId)}"/>`);
    if (st.basedOn) inner.push(`<${p}:basedOn ${p}:val="${esc(st.basedOn)}"/>`);
    if (st.link) inner.push(`<${p}:link ${p}:val="${esc(st.link)}"/>`);
    if (st.qFormat !== false && st.type === 'paragraph') inner.push(`<${p}:qFormat/>`);
    if (st.outlineLvl != null || st.pPr) {
      const ppr = [];
      if (st.outlineLvl != null) ppr.push(`<${p}:outlineLvl ${p}:val="${esc(st.outlineLvl)}"/>`);
      inner.push(`<${p}:pPr>${ppr.join('')}</${p}:pPr>`);
    }
    if (st.rPr) inner.push(styleRprBlock(st.rPr, p));
    if (st.tblStylePr) {
      for (const pr of st.tblStylePr) {
        inner.push(`<${p}:tblStylePr ${p}:type="${esc(pr.type)}">${pr.rPr ? styleRprBlock(pr.rPr, p) : ''}</${p}:tblStylePr>`);
      }
    }
    return `<${p}:style ${attrs.join(' ')}>${inner.join('')}</${p}:style>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<${p}:styles xmlns:${p}="${NS.w}">\n${dd}\n${blocks.join('\n')}\n</${p}:styles>\n`;
}

function themeXml({
  accent1 = '4F81BD',
  accent2 = 'C0504D',
  accent3 = '9BBB59',
  accent4 = '8064A2',
  accent5 = '4BACC6',
  accent6 = 'F79646',
  dk2 = '1F497D',
  lt2 = 'EEECE1',
  hlink = '0000FF',
  folHlink = '800080',
  dk1,
  lt1,
  major = { latin: 'Cambria', ea: '宋体', cs: 'Times New Roman' },
  minor = { latin: 'Calibri', ea: '楷体', cs: 'Arial' },
} = {}) {
  const slot = (name, spec) => {
    if (spec && spec.sysClr) {
      return `<a:${name}><a:sysClr val="${esc(spec.sysClr)}" lastClr="${esc(spec.lastClr)}"/></a:${name}>`;
    }
    const hex = typeof spec === 'string' ? spec : spec?.srgb;
    return `<a:${name}><a:srgbClr val="${esc(hex)}"/></a:${name}>`;
  };
  const dk1x = dk1 || { sysClr: 'windowText', lastClr: '000000' };
  const lt1x = lt1 || { sysClr: 'window', lastClr: 'FFFFFF' };
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="${NS.a}" name="xpandoc-fixture">
<a:themeElements>
<a:clrScheme name="xpandoc-fixture">
${slot('dk1', dk1x)}${slot('lt1', lt1x)}${slot('dk2', dk2)}${slot('lt2', lt2)}
${slot('accent1', accent1)}${slot('accent2', accent2)}${slot('accent3', accent3)}
${slot('accent4', accent4)}${slot('accent5', accent5)}${slot('accent6', accent6)}
${slot('hlink', hlink)}${slot('folHlink', folHlink)}
</a:clrScheme>
<a:fontScheme name="xpandoc-fixture">
<a:majorFont><a:latin typeface="${esc(major.latin)}"/><a:ea typeface="${esc(major.ea)}"/><a:cs typeface="${esc(major.cs)}"/></a:majorFont>
<a:minorFont><a:latin typeface="${esc(minor.latin)}"/><a:ea typeface="${esc(minor.ea)}"/><a:cs typeface="${esc(minor.cs)}"/></a:minorFont>
</a:fontScheme>
<a:fmtScheme name="xpandoc-fixture">
<a:fillStyleLst>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
</a:fillStyleLst>
<a:lnStyleLst>
<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>
<a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>
<a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>
</a:lnStyleLst>
<a:effectStyleLst>
<a:effectStyle><a:effectLst/></a:effectStyle>
<a:effectStyle><a:effectLst/></a:effectStyle>
<a:effectStyle><a:effectLst/></a:effectStyle>
</a:effectStyleLst>
<a:bgFillStyleLst>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
</a:bgFillStyleLst>
</a:fmtScheme>
</a:themeElements>
</a:theme>
`;
}

function numberingXml(opts = {}) {
  const p = 'w';
  let abstracts = opts.abstracts;
  let nums = opts.nums;
  if (!abstracts) {
    abstracts = [{
      abstractId: opts.abstractId ?? 0,
      levels: [{
        ilvl: opts.ilvl ?? 0,
        start: opts.start ?? 1,
        fmt: opts.fmt ?? 'decimal',
        lvlText: opts.lvlText ?? '%1.',
        rPr: opts.rPr,
      }],
    }];
    nums = [{ numId: opts.numId ?? 1, abstractId: opts.abstractId ?? 0, startOverride: opts.startOverride }];
  }
  const absXml = abstracts.map((ab) => {
    const lvls = (ab.levels || []).map((lv) => `<w:lvl w:ilvl="${esc(lv.ilvl)}">
<w:start w:val="${esc(lv.start ?? 1)}"/>
<w:numFmt w:val="${esc(lv.fmt || 'decimal')}"/>
<w:lvlText w:val="${esc(lv.lvlText || '%1.')}"/>
<w:lvlJc w:val="left"/>
${rPrXml(lv.rPr, p)}
</w:lvl>`).join('\n');
    return `<w:abstractNum w:abstractNumId="${esc(ab.abstractId)}">\n${lvls}\n</w:abstractNum>`;
  }).join('\n');
  const numXml = (nums || []).map((nm) => {
    const ov = nm.startOverride != null
      ? `<w:lvlOverride w:ilvl="${esc(nm.overrideIlvl ?? 0)}"><w:startOverride w:val="${esc(nm.startOverride)}"/></w:lvlOverride>`
      : '';
    return `<w:num w:numId="${esc(nm.numId)}"><w:abstractNumId w:val="${esc(nm.abstractId)}"/>${ov}</w:num>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="${NS.w}">
${absXml}
${numXml}
</w:numbering>
`;
}

function settingsXml({ themeFontLang, clrMap = true } = {}) {
  const lang = themeFontLang
    ? `<w:themeFontLang w:val="${esc(themeFontLang.val || 'en-US')}" w:eastAsia="${esc(themeFontLang.eastAsia || 'zh-CN')}" w:bidi="${esc(themeFontLang.bidi || 'ar-SA')}"/>`
    : '';
  const map = clrMap
    ? `<w:clrSchemeMapping w:bg1="light1" w:t1="dark1" w:bg2="light2" w:t2="dark2" w:accent1="accent1" w:accent2="accent2" w:accent3="accent3" w:accent4="accent4" w:accent5="accent5" w:accent6="accent6" w:hyperlink="hyperlink" w:followedHyperlink="followedHyperlink"/>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="${NS.w}">
${lang}${map}
</w:settings>
`;
}

function notesXml(kind, items) {
  const tag = kind === 'footnote' ? 'footnotes' : 'endnotes';
  const itemTag = kind;
  const seps = `<w:${itemTag} w:id="-1" w:type="separator"><w:p/></w:${itemTag}>
<w:${itemTag} w:id="0" w:type="continuationSeparator"><w:p/></w:${itemTag}>`;
  const body = items
    .map(
      (it) =>
        `<w:${itemTag} w:id="${esc(it.id)}">${paraXml({ pStyle: it.pStyle, runs: it.runs, math: it.math, innerXml: it.innerXml })}</w:${itemTag}>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:${tag} xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:m="${NS.m}">
${seps}
${body}
</w:${tag}>
`;
}

function coreXml({ title = '', subject = '', description = '', keywords = '', creator = 'xpandoc-fixture' } = {}) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="${NS.cp}" xmlns:dc="${NS.dc}" xmlns:dcterms="${NS.dcterms}" xmlns:xsi="${NS.xsi}">
<dc:title>${esc(title)}</dc:title>
<dc:subject>${esc(subject)}</dc:subject>
<dc:creator>${esc(creator)}</dc:creator>
<cp:keywords>${esc(keywords)}</cp:keywords>
<dc:description>${esc(description)}</dc:description>
</cp:coreProperties>
`;
}

function customXml(properties) {
  const body = properties
    .map(
      (pr, i) =>
        `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${esc(pr.name)}"><vt:lpwstr>${esc(pr.value)}</vt:lpwstr></property>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="${NS.cust}" xmlns:vt="${NS.vt}">
${body}
</Properties>
`;
}

function relsXml(relationships, xmlns = NS.pkgRel) {
  const body = relationships
    .map((rel) => `<Relationship Id="${esc(rel.id)}" Type="${esc(rel.type)}" Target="${esc(rel.target)}"${rel.targetMode ? ` TargetMode="${esc(rel.targetMode)}"` : ''}/>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${xmlns}">
${body}
</Relationships>
`;
}

function contentTypesXml(overrides, extraDefaults = []) {
  const defaults = [
    ['rels', 'application/vnd.openxmlformats-package.relationships+xml'],
    ['xml', 'application/xml'],
    ...extraDefaults,
  ];
  const d = defaults.map(([ext, ct]) => `<Default Extension="${ext}" ContentType="${ct}"/>`).join('\n');
  const o = overrides.map((ov) => `<Override PartName="${ov.part}" ContentType="${ov.type}"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${NS.ct}">
${d}
${o}
</Types>
`;
}

function drawingPixel(embedRid, { id = 1, name = 'pixel' } = {}) {
  return `<w:r><w:drawing>
<wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="${NS.a}" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="${NS.r}">
<wp:extent cx="9525" cy="9525"/>
<wp:docPr id="${esc(id)}" name="${esc(name)}"/>
<a:graphic>
<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:pic>
<pic:nvPicPr><pic:cNvPr id="${esc(id)}" name="${esc(name)}.png"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="${embedRid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr>
<a:xfrm><a:off x="0" y="0"/><a:ext cx="9525" cy="9525"/></a:xfrm>
<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
</pic:spPr>
</pic:pic>
</a:graphicData>
</a:graphic>
</wp:inline>
</w:drawing></w:r>`;
}

function oMathFraction() {
  return `<m:oMathPara xmlns:m="${NS.m}"><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara>`;
}

function oMathInlineFraction() {
  return `<m:oMath xmlns:m="${NS.m}"><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>`;
}

function oMathDisplayRadSub() {
  return `<m:oMathPara xmlns:m="${NS.m}"><m:oMath><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e><m:sSub><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sub><m:r><m:t>i</m:t></m:r></m:sub></m:sSub></m:e></m:rad></m:oMath></m:oMathPara>`;
}

function oMathMatrixIntegral() {
  return `<m:oMathPara xmlns:m="${NS.m}"><m:oMath>
<m:nary><m:naryPr><m:chr m:val="∫"/><m:limLoc m:val="undOvr"/></m:naryPr><m:sub><m:r><m:t>0</m:t></m:r></m:sub><m:sup><m:r><m:t>1</m:t></m:r></m:sup><m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary>
<m:r><m:t>+</m:t></m:r>
<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="2"/></m:mcPr></m:mc></m:mcs></m:mPr>
<m:mr><m:e><m:r><m:t>a</m:t></m:r></m:e><m:e><m:r><m:t>b</m:t></m:r></m:e></m:mr>
<m:mr><m:e><m:r><m:t>c</m:t></m:r></m:e><m:e><m:r><m:t>d</m:t></m:r></m:e></m:mr>
</m:m>
</m:oMath></m:oMathPara>`;
}

function reprefixWm(xml) {
  return xml
    .replaceAll('xmlns:w=', 'xmlns:w2=')
    .replaceAll('xmlns:m=', 'xmlns:m2=')
    .replaceAll('<w:', '<w2:')
    .replaceAll('</w:', '</w2:')
    .replaceAll('<m:', '<m2:')
    .replaceAll('</m:', '</m2:')
    .replaceAll(' w:', ' w2:')
    .replaceAll(' m:', ' m2:');
}

function loc(sourceObjectId, { paraIndex, runIndex, text, rPr, part = 'word/document.xml', table, cell, note }) {
  return {
    sourceObjectId,
    part,
    paraIndex,
    runIndex,
    text,
    tableIndex: table,
    cell,
    note,
    rPrFingerprint: fingerprint(rPr),
  };
}

function baseStyles({
  normalRpr,
  heading1Rpr = { b: true, sz: '36' },
  heading2Rpr = { b: true, sz: '32' },
  extra = [],
  docDefaults,
} = {}) {
  return stylesXml({
    docDefaults: docDefaults || { rFonts: { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: '宋体' }, sz: '24', szCs: '24' },
    styles: [
      { type: 'paragraph', styleId: 'Normal', name: 'Normal', default: true, rPr: normalRpr },
      { type: 'paragraph', styleId: 'Heading1', name: 'heading 1', basedOn: 'Normal', outlineLvl: 0, rPr: heading1Rpr },
      { type: 'paragraph', styleId: 'Heading2', name: 'heading 2', basedOn: 'Normal', outlineLvl: 1, rPr: heading2Rpr },
      { type: 'character', styleId: 'DefaultParagraphFont', name: 'Default Paragraph Font', default: true },
      ...extra,
    ],
  });
}

function assembleFiles(spec) {
  if (spec.files) return spec.files;
  const stylesPath = spec.stylesPath || 'word/styles.xml';
  const themePath = spec.themePath || 'word/theme/theme1.xml';
  const files = {};
  const overrides = [{ part: '/word/document.xml', type: CT.document }];
  const extraDefaults = [];
  const rootRels = [{ id: 'rId1', type: REL.officeDocument, target: 'word/document.xml' }];
  const docRels = [];
  let rid = 1;

  files['word/document.xml'] = spec.document;

  if (spec.styles) {
    files[stylesPath] = spec.styles;
    overrides.push({ part: `/${stylesPath}`, type: CT.styles });
    docRels.push({ id: `rId${rid++}`, type: REL.styles, target: path.posix.relative('word', stylesPath) });
  }
  if (spec.theme) {
    files[themePath] = spec.theme;
    overrides.push({ part: `/${themePath}`, type: CT.theme });
    docRels.push({ id: `rId${rid++}`, type: REL.theme, target: path.posix.relative('word', themePath) });
  }
  if (spec.numbering) {
    files['word/numbering.xml'] = spec.numbering;
    overrides.push({ part: '/word/numbering.xml', type: CT.numbering });
    docRels.push({ id: `rId${rid++}`, type: REL.numbering, target: 'numbering.xml' });
  }
  if (spec.settings) {
    files['word/settings.xml'] = spec.settings;
    overrides.push({ part: '/word/settings.xml', type: CT.settings });
    docRels.push({ id: `rId${rid++}`, type: REL.settings, target: 'settings.xml' });
  }
  if (spec.footnotes) {
    files['word/footnotes.xml'] = spec.footnotes;
    overrides.push({ part: '/word/footnotes.xml', type: CT.footnotes });
    docRels.push({ id: `rId${rid++}`, type: REL.footnotes, target: 'footnotes.xml' });
  }
  if (spec.endnotes) {
    files['word/endnotes.xml'] = spec.endnotes;
    overrides.push({ part: '/word/endnotes.xml', type: CT.endnotes });
    docRels.push({ id: `rId${rid++}`, type: REL.endnotes, target: 'endnotes.xml' });
  }
  if (spec.image) {
    files['word/media/pixel.png'] = spec.image;
    extraDefaults.push(['png', 'image/png']);
    docRels.push({ id: spec.imageRid || `rId${rid++}`, type: REL.image, target: 'media/pixel.png' });
  }
  if (spec.extraDefaults) extraDefaults.push(...spec.extraDefaults);
  if (spec.extraDocRels) {
    for (const rel of spec.extraDocRels) docRels.push(rel);
  }
  if (spec.core) {
    files['docProps/core.xml'] = spec.core;
    overrides.push({ part: '/docProps/core.xml', type: CT.core });
    rootRels.push({ id: 'rId2', type: REL.core, target: 'docProps/core.xml' });
  }
  if (spec.custom) {
    files['docProps/custom.xml'] = spec.custom;
    overrides.push({ part: '/docProps/custom.xml', type: CT.custom });
    rootRels.push({ id: 'rId3', type: REL.custom, target: 'docProps/custom.xml' });
  }
  if (spec.extraParts) Object.assign(files, spec.extraParts);
  if (spec.decoys) Object.assign(files, spec.decoys);
  if (spec.extraOverrides) overrides.push(...spec.extraOverrides);
  if (spec.extraRootRels) rootRels.push(...spec.extraRootRels);

  files['[Content_Types].xml'] = contentTypesXml(overrides, extraDefaults);
  files['_rels/.rels'] = relsXml(rootRels);
  if (docRels.length) files['word/_rels/document.xml.rels'] = relsXml(docRels);
  return files;
}

function objMap(list) {
  const o = {};
  for (const item of list) o[item.sourceObjectId] = item;
  return o;
}

function fx({
  id,
  file,
  variable,
  layer,
  profile = null,
  baseSizePt = null,
  tolerance = null,
  objects,
  expect,
  expectByObjectId,
  notes,
  extraFiles,
  skipZip = false,
  parameterizedOf,
  selector,
  oid: _oid,
  paragraphs: _paragraphs,
  ...pack
}) {
  return {
    id,
    file,
    variable,
    layer,
    profile,
    baseSizePt,
    tolerance,
    objects,
    expect,
    expectByObjectId,
    notes,
    extraFiles,
    skipZip,
    parameterizedOf,
    selector,
    pack,
  };
}

function directRun(text, rPr, extra) {
  return fx({
    ...extra,
    document: extra.document || documentXml({ paragraphs: extra.paragraphs || [{ runs: [{ text, rPr }] }] }),
    styles: extra.styles === undefined ? baseStyles() : extra.styles,
    objects: extra.objects || [loc(extra.oid || 'run', { paraIndex: 0, runIndex: 0, text, rPr })],
  });
}

function bodyPara(text, rPr, pStyle) {
  return { pStyle, runs: [{ text, rPr }] };
}

const TNR_RED_24 = {
  rFonts: { ascii: 'Times New Roman', hAnsi: 'Times New Roman' },
  sz: '24',
  color: { val: 'FF0000' },
};

function tableStyle({ whole, regions }) {
  return {
    type: 'table',
    styleId: 'CondTable',
    name: 'Cond Table',
    rPr: whole,
    tblStylePr: Object.entries(regions).map(([type, rPr]) => ({ type, rPr })),
  };
}

function grid3(look, cellRpr) {
  const rows = [];
  for (let r = 1; r <= 3; r += 1) {
    const row = [];
    for (let c = 1; c <= 3; c += 1) {
      const text = `R${r}C${c}`;
      row.push({ text, rPr: cellRpr });
    }
    rows.push(row);
  }
  return {
    styleId: 'CondTable',
    tblLook: look,
    cols: ['1440', '1440', '1440'],
    rows,
  };
}

function cellObjects(prefix, rPr) {
  const list = [];
  let para = 0;
  for (let r = 1; r <= 3; r += 1) {
    for (let c = 1; c <= 3; c += 1) {
      const text = `R${r}C${c}`;
      list.push(
        loc(`${prefix}-r${r}c${c}`, {
          paraIndex: para,
          runIndex: 0,
          text,
          rPr,
          table: 0,
          cell: { row: r - 1, col: c - 1 },
        }),
      );
      para += 1;
    }
  }
  return list;
}

function buildFixtures() {
  const out = [];

  // --- CAP ---
  out.push(
    directRun('EnhancementOff', TNR_RED_24, {
      id: 'CAP-01',
      file: 'enhancement-off.docx',
      variable: 'same direct rPr as a capture sample; used with enhancement disabled',
      layer: 'L1',
      oid: 'probe-run',
      expect: {
        ...L1_NO_CSS,
        text: 'EnhancementOff',
        sourceFontAscii: 'Times New Roman',
        sourceColorVal: 'FF0000',
        sourceSizeHalfPoints: '24',
        projectSourceMetaMustBeAbsent: true,
        projectSourceAttrMustBeAbsent: true,
        warningsMustNotBeSwallowed: true,
      },
    }),
  );

  out.push(
    directRun('Hello', TNR_RED_24, {
      id: 'CAP-02',
      file: 'direct-font-color-size.docx',
      variable: 'one run: Times New Roman + FF0000 + sz=24',
      layer: 'L1',
      oid: 'direct-run',
      expect: {
        ...L1_NO_CSS,
        text: 'Hello',
        sourceFontAscii: 'Times New Roman',
        sourceFontHAnsi: 'Times New Roman',
        sourceColorVal: 'FF0000',
        sourceSizeHalfPoints: '24',
        sourceSizeCsHalfPoints: null,
        missingFieldsMustNotBeZero: true,
      },
    }),
  );

  const inheritedStyleRpr = { rFonts: { ascii: 'Georgia', hAnsi: 'Georgia' }, sz: '28', color: { val: '00AA00' } };
  out.push(
    fx({
      id: 'CAP-03',
      file: 'inherited-only.docx',
      variable: 'run has no rPr; paragraph style BodyInherit supplies font/size/color',
      layer: 'L1',
      document: documentXml({ paragraphs: [{ pStyle: 'BodyInherit', runs: [{ text: 'InheritedOnly' }] }] }),
      styles: baseStyles({
        extra: [{ type: 'paragraph', styleId: 'BodyInherit', name: 'Body Inherit', basedOn: 'Normal', rPr: inheritedStyleRpr }],
      }),
      objects: [loc('inherited-run', { paraIndex: 0, runIndex: 0, text: 'InheritedOnly', rPr: null })],
      expect: {
        ...L1_NO_CSS,
        text: 'InheritedOnly',
        directRprPresent: false,
        contextParagraphStyleId: 'BodyInherit',
        styleDeclaration: {
          styleId: 'BodyInherit',
          sourceFontAscii: 'Georgia',
          sourceSizeHalfPoints: '28',
          sourceColorVal: '00AA00',
        },
        mustNotTreatAsUnformatted: true,
      },
    }),
  );

  out.push(
    directRun('SourceOnlyNoFilter', TNR_RED_24, {
      id: 'CAP-04',
      file: 'source-without-filter.docx',
      variable: 'docx_style_data on, JSON out, Lua filter not executed',
      layer: 'L1',
      oid: 'source-run',
      expect: {
        ...L1_NO_CSS,
        text: 'SourceOnlyNoFilter',
        sourceFontAscii: 'Times New Roman',
        sourceColorVal: 'FF0000',
        sourceSizeHalfPoints: '24',
        mustNotSelectBodyBase: true,
        mustNotEmitBusinessCss: true,
        sourceAndContextOnly: true,
      },
    }),
  );

  out.push(
    directRun('WrongEngineHandshake', TNR_RED_24, {
      id: 'CAP-05',
      file: 'wrong-engine-handshake.docx',
      variable: 'input used when unpatched official WASM is paired with preserve request',
      layer: 'L1',
      oid: 'handshake-run',
      expect: {
        ...L1_NO_CSS,
        text: 'WrongEngineHandshake',
        handshakeMustFail: true,
        noSilentDowngrade: true,
        mustReportActualEngineHash: true,
      },
    }),
  );

  const dualSize = {
    rFonts: { ascii: 'Times New Roman', hAnsi: 'Times New Roman' },
    sz: '24',
    szCs: '28',
    color: { val: '112233' },
  };
  out.push(
    directRun('DualSize', dualSize, {
      id: 'CAP-06',
      file: 'sz-and-szcs.docx',
      variable: 'same run declares sz=24 and szCs=28 independently',
      layer: 'L1',
      oid: 'dual-size-run',
      expect: {
        ...L1_NO_CSS,
        text: 'DualSize',
        sourceSizeHalfPoints: '24',
        sourceSizeCsHalfPoints: '28',
        sizeFieldsIndependent: true,
        missingFieldsMustNotBeZero: true,
        units: { sz: 'half-points', szCs: 'half-points' },
      },
    }),
  );

  const cap07doc = documentXml({
    mathNs: true,
    paragraphs: [
      {
        runs: [{ text: 'Hello', rPr: TNR_RED_24 }],
        math: `<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>`,
      },
    ],
  });
  out.push(
    fx({
      id: 'CAP-07',
      file: 'namespace-prefix-w2.docx',
      variable: 'duplicate of Times/FF0000/sz=24 + oMath, prefixes w→w2 and m→m2, same URIs',
      layer: 'L1',
      document: reprefixWm(cap07doc),
      styles: reprefixWm(baseStyles()),
      objects: [
        loc('direct-run', { paraIndex: 0, runIndex: 0, text: 'Hello', rPr: TNR_RED_24 }),
        loc('math-t', { paraIndex: 0, text: 'x', part: 'word/document.xml' }),
      ],
      expect: {
        ...L1_NO_CSS,
        text: 'Hello',
        sourceFontAscii: 'Times New Roman',
        sourceColorVal: 'FF0000',
        sourceSizeHalfPoints: '24',
        namespacePrefixIsNotW: true,
        namespaceUriUnchanged: {
          w2: NS.w,
          m2: NS.m,
        },
        equivalentToFixture: 'CAP-02',
        mustNotMissCollectDueToHardcodedPrefix: true,
        mathText: 'x',
      },
      notes: 'Hardcoded w: / m: lookups must still collect rPr and math.',
    }),
  );

  const cap08style = baseStyles({
    extra: [{ type: 'paragraph', styleId: 'BodyAtypical', name: 'Body Atypical', basedOn: 'Normal', rPr: { sz: '24', color: { val: '123456' } } }],
  });
  const cap08decoyStyle = baseStyles({
    extra: [{ type: 'paragraph', styleId: 'BodyAtypical', name: 'Body Atypical', basedOn: 'Normal', rPr: { sz: '144', color: { val: 'FF00FF' } } }],
  });
  out.push(
    fx({
      id: 'CAP-08',
      file: 'atypical-part-targets.docx',
      variable: 'styles/theme relationship targets are non-default paths; decoy same-name parts exist',
      layer: 'L1',
      document: documentXml({ paragraphs: [{ pStyle: 'BodyAtypical', runs: [{ text: 'AtypicalParts' }] }] }),
      styles: cap08style,
      stylesPath: 'word/styles/main-styles.xml',
      theme: themeXml({ accent2: '4F81BD' }),
      themePath: 'word/theme/custom-theme.xml',
      decoys: {
        'word/styles.xml': cap08decoyStyle,
        'word/theme/theme1.xml': themeXml({ accent2: 'FF00FF', accent1: '00FFFF' }),
      },
      extraOverrides: [
        { part: '/word/styles.xml', type: CT.styles },
        { part: '/word/theme/theme1.xml', type: CT.theme },
      ],
      objects: [loc('atypical-run', { paraIndex: 0, runIndex: 0, text: 'AtypicalParts', rPr: null })],
      expect: {
        ...L1_NO_CSS,
        text: 'AtypicalParts',
        resolvePartsViaRelationships: true,
        stylesPart: 'word/styles/main-styles.xml',
        themePart: 'word/theme/custom-theme.xml',
        mustNotReadDecoyStyles: 'word/styles.xml',
        mustNotReadDecoyTheme: 'word/theme/theme1.xml',
        decoyStyleSizeHalfPoints: '144',
        realStyleSizeHalfPoints: '24',
        sourcePartTraceable: true,
      },
    }),
  );

  const hello1 = { rFonts: { ascii: 'Times New Roman', hAnsi: 'Times New Roman' }, sz: '24', color: { val: 'FF0000' } };
  const hello2 = { rFonts: { ascii: 'Arial', hAnsi: 'Arial' }, sz: '28', color: { val: '00FF00' } };
  const hello3 = { rFonts: { ascii: 'Courier New', hAnsi: 'Courier New' }, sz: '32', color: { val: '0000FF' } };
  out.push(
    fx({
      id: 'CAP-09',
      file: 'same-text-three-positions.docx',
      variable: 'three paragraphs all text Hello, distinct font/color/size',
      layer: 'L1',
      document: documentXml({
        paragraphs: [
          { runs: [{ text: 'Hello', rPr: hello1 }] },
          { runs: [{ text: 'Hello', rPr: hello2 }] },
          { runs: [{ text: 'Hello', rPr: hello3 }] },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('hello-times-red', { paraIndex: 0, runIndex: 0, text: 'Hello', rPr: hello1 }),
        loc('hello-arial-green', { paraIndex: 1, runIndex: 0, text: 'Hello', rPr: hello2 }),
        loc('hello-courier-blue', { paraIndex: 2, runIndex: 0, text: 'Hello', rPr: hello3 }),
      ],
      expect: {
        ...L1_NO_CSS,
        mustNotMatchByTextSearchAlone: true,
      },
      expectByObjectId: {
        'hello-times-red': { sourceFontAscii: 'Times New Roman', sourceColorVal: 'FF0000', sourceSizeHalfPoints: '24', text: 'Hello' },
        'hello-arial-green': { sourceFontAscii: 'Arial', sourceColorVal: '00FF00', sourceSizeHalfPoints: '28', text: 'Hello' },
        'hello-courier-blue': { sourceFontAscii: 'Courier New', sourceColorVal: '0000FF', sourceSizeHalfPoints: '32', text: 'Hello' },
      },
    }),
  );

  out.push(
    fx({
      id: 'CAP-10',
      file: 'split-runs-same-rpr.docx',
      variable: 'HelloWorld split into two runs with identical rPr',
      layer: 'L1',
      document: documentXml({
        paragraphs: [
          {
            runs: [
              { text: 'Hello', rPr: TNR_RED_24 },
              { text: 'World', rPr: TNR_RED_24 },
            ],
          },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('split-a', { paraIndex: 0, runIndex: 0, text: 'Hello', rPr: TNR_RED_24 }),
        loc('split-b', { paraIndex: 0, runIndex: 1, text: 'World', rPr: TNR_RED_24 }),
      ],
      expect: {
        ...L1_NO_CSS,
        concatenatedText: 'HelloWorld',
        mustNotDuplicateContent: true,
        equivalentStyleAcrossSplits: true,
        sourceFontAscii: 'Times New Roman',
        sourceColorVal: 'FF0000',
        sourceSizeHalfPoints: '24',
      },
    }),
  );

  const customParaRpr = { rFonts: { ascii: 'Palatino Linotype', hAnsi: 'Palatino Linotype' }, sz: '24', color: { val: '334455' } };
  out.push(
    fx({
      id: 'CAP-11',
      file: 'custom-style-bookmark.docx',
      variable: 'custom paragraph style + bookmark; +styles must keep custom-style/id',
      layer: 'L1',
      document: documentXml({
        paragraphs: [
          {
            pStyle: 'MyCustom',
            bookmarkStart: { id: '0', name: 'existingBookmark' },
            bookmarkEnd: { id: '0' },
            runs: [{ text: 'CustomKept', rPr: customParaRpr }],
          },
        ],
      }),
      styles: baseStyles({
        extra: [{ type: 'paragraph', styleId: 'MyCustom', name: 'My Custom Style', custom: true, basedOn: 'Normal', rPr: customParaRpr }],
      }),
      objects: [loc('custom-run', { paraIndex: 0, runIndex: 0, text: 'CustomKept', rPr: customParaRpr })],
      expect: {
        ...L1_NO_CSS,
        text: 'CustomKept',
        customStyleName: 'My Custom Style',
        customStyleId: 'MyCustom',
        bookmarkName: 'existingBookmark',
        mustNotOverwriteCustomStyleOrId: true,
        projectUsesIndependentNamespace: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'CAP-12',
      file: null,
      skipZip: true,
      variable: 'enriched JSON protocol versions (no schema / 1.0 / unknown major 2.0)',
      layer: 'L1',
      extraFiles: {
        'no-schema.json': {
          'pandoc-api-version': [1, 23, 1],
          meta: {},
          blocks: [{ t: 'Para', c: [{ t: 'Str', c: 'NoProtocol' }] }],
        },
        'supported-schema.json': {
          'pandoc-api-version': [1, 23, 1],
          meta: {
            'docx-style-source.protocol': { t: 'MetaString', c: 'docx-style-source' },
            'docx-style-source.version': { t: 'MetaString', c: '1.0' },
          },
          blocks: [{ t: 'Para', c: [{ t: 'Str', c: 'SupportedProtocol' }] }],
        },
        'unknown-major.json': {
          'pandoc-api-version': [1, 23, 1],
          meta: {
            'docx-style-source.protocol': { t: 'MetaString', c: 'docx-style-source' },
            'docx-style-source.version': { t: 'MetaString', c: '2.0' },
          },
          blocks: [{ t: 'Para', c: [{ t: 'Str', c: 'UnknownMajor' }] }],
        },
      },
      objects: [],
      expect: {
        ...L1_NO_CSS,
        noSchema: { action: 'treat-as-ordinary-ast', mustNotEmitBusinessCss: true },
        supported: { protocol: 'docx-style-source', version: '1.0', mayParse: true },
        unknownMajor: { mustRejectParse: true, mustNotBlindlyParse: true, mustNotEmitPlausibleCss: true },
      },
    }),
  );

  const bodyRpr = { sz: '24', color: { val: '111111' } };
  const tableRpr = { sz: '20', color: { val: '222222' } };
  const fnRpr = { sz: '18', color: { val: '333333' } };
  const enRpr = { sz: '16', color: { val: '444444' } };
  const delRpr = { sz: '48', color: { val: 'FF00FF' } };
  out.push(
    fx({
      id: 'CAP-13',
      file: 'body-table-notes-del.docx',
      variable: 'distinct styles in body, table, footnote, endnote, and w:del',
      layer: 'L1',
      document: documentXml({
        paragraphs: [
          {
            runs: [
              { text: 'BodyVisible', rPr: bodyRpr },
              { footnoteReference: '1', rPr: { rStyle: 'FootnoteReference' } },
              { endnoteReference: '1', rPr: { rStyle: 'EndnoteReference' } },
            ],
          },
          {
            innerXml: `<w:del w:author="tester" w:date="2020-01-01T00:00:00Z" w:id="1">${runXml({ delText: 'DeletedMagenta', rPr: delRpr })}</w:del>`,
          },
          { table: { cols: ['2400'], tblLook: { noHBand: 1, noVBand: 1 }, rows: [[{ text: 'TableCell', rPr: tableRpr }]] } },
        ],
      }),
      styles: baseStyles(),
      footnotes: notesXml('footnote', [{ id: '1', pStyle: 'FootnoteText', runs: [{ text: 'FootnoteBody', rPr: fnRpr }] }]),
      endnotes: notesXml('endnote', [{ id: '1', pStyle: 'EndnoteText', runs: [{ text: 'EndnoteBody', rPr: enRpr }] }]),
      objects: [
        loc('body-run', { paraIndex: 0, runIndex: 0, text: 'BodyVisible', rPr: bodyRpr }),
        loc('table-run', { paraIndex: 2, runIndex: 0, text: 'TableCell', rPr: tableRpr, table: 0, cell: { row: 0, col: 0 } }),
        loc('footnote-run', { part: 'word/footnotes.xml', paraIndex: 0, runIndex: 0, text: 'FootnoteBody', rPr: fnRpr, note: 'footnote' }),
        loc('endnote-run', { part: 'word/endnotes.xml', paraIndex: 0, runIndex: 0, text: 'EndnoteBody', rPr: enRpr, note: 'endnote' }),
        loc('deleted-run', { paraIndex: 1, text: 'DeletedMagenta', rPr: delRpr }),
      ],
      expect: {
        ...L1_NO_CSS,
        revisionPolicy: 'use-selected-mode',
        mustNotBackfillIgnoredDeletionIntoBody: true,
      },
      expectByObjectId: {
        'body-run': { sourceColorVal: '111111', sourceSizeHalfPoints: '24', text: 'BodyVisible', scope: 'body' },
        'table-run': { sourceColorVal: '222222', sourceSizeHalfPoints: '20', text: 'TableCell', scope: 'table' },
        'footnote-run': { sourceColorVal: '333333', sourceSizeHalfPoints: '18', text: 'FootnoteBody', scope: 'footnote', sourcePart: 'word/footnotes.xml' },
        'endnote-run': { sourceColorVal: '444444', sourceSizeHalfPoints: '16', text: 'EndnoteBody', scope: 'endnote', sourcePart: 'word/endnotes.xml' },
        'deleted-run': { sourceColorVal: 'FF00FF', sourceSizeHalfPoints: '48', text: 'DeletedMagenta', scope: 'w:del' },
      },
    }),
  );

  out.push(
    fx({
      id: 'CAP-14',
      file: 'forged-docx-style-source-metadata.docx',
      variable: 'core/custom props forge docx-style-source protocol fields',
      layer: 'L1',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'ForgedMeta', rPr: TNR_RED_24 }] }] }),
      styles: baseStyles(),
      core: coreXml({
        title: 'docx-style-source',
        subject: 'docx-style-source.protocol=docx-style-source',
        keywords: 'docx-style-source.version=9.9',
        description: '{"docx-style-source":{"protocol":"docx-style-source","version":"9.9","engine":{"extension":"docx_style_data","forged":true}}}',
        creator: 'forged-reader',
      }),
      custom: customXml([
        { name: 'docx-style-source.protocol', value: 'docx-style-source' },
        { name: 'docx-style-source.version', value: '9.9' },
        { name: 'docx-style-source.engine', value: 'forged' },
        { name: 'docx-style-source', value: 'user-metadata-must-not-overwrite-reader-internal-meta' },
      ]),
      objects: [loc('forged-meta-run', { paraIndex: 0, runIndex: 0, text: 'ForgedMeta', rPr: TNR_RED_24 })],
      expect: {
        ...L1_NO_CSS,
        text: 'ForgedMeta',
        assertion:
          'Reader internal docx-style-source meta is not overwritten by DOCX core/custom properties that contain forged docx-style-source fields.',
        readerInternalMetaMustNotBeOverwrittenByUserMetadata: true,
        forgedCoreAndCustomPropertiesMustNotGrantCapabilities: true,
        conflictDiagnosticRequired: true,
        enhancementCapabilityMustNotBeForgeable: true,
        userMetadataMayRemainAsOrdinaryDocProps: true,
      },
    }),
  );

  // --- ST ---
  const st01defaults = {
    rFonts: { ascii: 'Cambria', hAnsi: 'Cambria', eastAsia: '宋体' },
    sz: '22',
    szCs: '22',
    color: { val: '445566' },
  };
  out.push(
    fx({
      id: 'ST-01',
      file: 'docdefaults-11pt.docx',
      variable: 'only docDefaults set 11pt + body font + color; run has no rPr',
      layer: 'L2',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'DocDefaultBody' }] }] }),
      styles: stylesXml({
        docDefaults: st01defaults,
        styles: [{ type: 'paragraph', styleId: 'Normal', name: 'Normal', default: true }],
      }),
      objects: [loc('default-run', { paraIndex: 0, runIndex: 0, text: 'DocDefaultBody', rPr: null })],
      expect: {
        ...L1_NO_CSS,
        text: 'DocDefaultBody',
        sourceSizeHalfPoints: null,
        effectiveSizePt: 11,
        effectiveFontAscii: 'Cambria',
        effectiveColorRgb: '445566',
        provenance: {
          size: { layer: 'docDefaults', property: 'sz', sourceValue: '22' },
          font: { layer: 'docDefaults', property: 'rFonts.ascii', sourceValue: 'Cambria' },
          color: { layer: 'docDefaults', property: 'color.val', sourceValue: '445566' },
        },
        mustNotAssumeFixed12pt: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-02',
      file: 'paragraph-style-14pt.docx',
      variable: 'paragraph style rPr 14pt; run has no direct size; pPr/rPr not used for body',
      layer: 'L2',
      document: documentXml({
        paragraphs: [{ pStyle: 'Body14', markRPr: { sz: '96' }, runs: [{ text: 'ParaStyleFourteen' }] }],
      }),
      styles: baseStyles({
        extra: [{ type: 'paragraph', styleId: 'Body14', name: 'Body 14', basedOn: 'Normal', rPr: { sz: '28' } }],
      }),
      objects: [loc('para-style-run', { paraIndex: 0, runIndex: 0, text: 'ParaStyleFourteen', rPr: null })],
      expect: {
        ...L1_NO_CSS,
        text: 'ParaStyleFourteen',
        sourceSizeHalfPoints: null,
        paragraphMarkSizeHalfPoints: '96',
        effectiveSizePt: 14,
        provenance: { size: { layer: 'paragraph-style', styleId: 'Body14', sourceValue: '28' } },
        notFrom: 'paragraph-mark',
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-03',
      file: 'basedon-chain-abc.docx',
      variable: 'styles A→B→C provide font, size, color respectively',
      layer: 'L2',
      document: documentXml({ paragraphs: [{ pStyle: 'StyleC', runs: [{ text: 'ChainABC' }] }] }),
      styles: baseStyles({
        extra: [
          { type: 'paragraph', styleId: 'StyleA', name: 'Style A', basedOn: 'Normal', rPr: { rFonts: { ascii: 'Georgia', hAnsi: 'Georgia' } } },
          { type: 'paragraph', styleId: 'StyleB', name: 'Style B', basedOn: 'StyleA', rPr: { sz: '28' } },
          { type: 'paragraph', styleId: 'StyleC', name: 'Style C', basedOn: 'StyleB', rPr: { color: { val: '0000FF' } } },
        ],
      }),
      objects: [loc('chain-run', { paraIndex: 0, runIndex: 0, text: 'ChainABC', rPr: null })],
      expect: {
        ...L1_NO_CSS,
        text: 'ChainABC',
        effectiveFontAscii: 'Georgia',
        effectiveSizePt: 14,
        effectiveColorRgb: '0000FF',
        provenance: {
          font: { layer: 'paragraph-style', styleId: 'StyleA', property: 'rFonts.ascii' },
          size: { layer: 'paragraph-style', styleId: 'StyleB', property: 'sz', sourceValue: '28' },
          color: { layer: 'paragraph-style', styleId: 'StyleC', property: 'color.val', sourceValue: '0000FF' },
        },
        provenanceMayDifferPerProperty: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-04',
      file: 'character-style-overrides-color.docx',
      variable: 'paragraph red 12pt; character style blue with no size',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          {
            pStyle: 'ParaRed12',
            runs: [{ text: 'CharBlueKeepSize', rPr: { rStyle: 'CharBlue' } }],
          },
        ],
      }),
      styles: baseStyles({
        extra: [
          { type: 'paragraph', styleId: 'ParaRed12', name: 'Para Red 12', basedOn: 'Normal', rPr: { sz: '24', color: { val: 'FF0000' } } },
          { type: 'character', styleId: 'CharBlue', name: 'Char Blue', rPr: { color: { val: '0000FF' } } },
        ],
      }),
      objects: [loc('char-blue-run', { paraIndex: 0, runIndex: 0, text: 'CharBlueKeepSize', rPr: { rStyle: 'CharBlue' } })],
      expect: {
        ...L1_NO_CSS,
        text: 'CharBlueKeepSize',
        effectiveColorRgb: '0000FF',
        effectiveSizePt: 12,
        provenance: {
          color: { layer: 'character-style', styleId: 'CharBlue' },
          size: { layer: 'paragraph-style', styleId: 'ParaRed12', sourceValue: '24' },
        },
        mustNotReplaceWholeStyleObject: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-05',
      file: 'direct-overrides-char-style.docx',
      variable: 'character style 14pt blue; direct run 10pt red; font still inherited',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          {
            pStyle: 'Normal',
            runs: [
              {
                text: 'DirectTenRed',
                rPr: { rStyle: 'Char14Blue', sz: '20', color: { val: 'FF0000' } },
              },
            ],
          },
        ],
      }),
      styles: baseStyles({
        docDefaults: { rFonts: { ascii: 'Cambria', hAnsi: 'Cambria' }, sz: '24' },
        extra: [{ type: 'character', styleId: 'Char14Blue', name: 'Char 14 Blue', rPr: { sz: '28', color: { val: '0000FF' } } }],
      }),
      objects: [
        loc('direct-run', {
          paraIndex: 0,
          runIndex: 0,
          text: 'DirectTenRed',
          rPr: { rStyle: 'Char14Blue', sz: '20', color: { val: 'FF0000' } },
        }),
      ],
      expect: {
        ...L1_NO_CSS,
        text: 'DirectTenRed',
        sourceSizeHalfPoints: '20',
        sourceColorVal: 'FF0000',
        effectiveSizePt: 10,
        effectiveColorRgb: 'FF0000',
        effectiveFontAscii: 'Cambria',
        provenance: {
          size: { layer: 'direct-run', sourceValue: '20' },
          color: { layer: 'direct-run', sourceValue: 'FF0000' },
          font: { layer: 'docDefaults', sourceValue: 'Cambria' },
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-06',
      file: 'highlight-none-clears.docx',
      variable: 'paragraph style highlight yellow; run explicit highlight none',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          { pStyle: 'ParaYellow', runs: [{ text: 'ClearedHighlight', rPr: { highlight: 'none' } }] },
          { pStyle: 'ParaYellow', runs: [{ text: 'StillYellow' }] },
        ],
      }),
      styles: baseStyles({
        extra: [{ type: 'paragraph', styleId: 'ParaYellow', name: 'Para Yellow', basedOn: 'Normal', rPr: { highlight: 'yellow' } }],
      }),
      objects: [
        loc('cleared-run', { paraIndex: 0, runIndex: 0, text: 'ClearedHighlight', rPr: { highlight: 'none' } }),
        loc('inherited-hl-run', { paraIndex: 1, runIndex: 0, text: 'StillYellow', rPr: null }),
      ],
      expectByObjectId: {
        'cleared-run': {
          sourceHighlight: 'none',
          effectiveHighlight: 'none',
          noneIsNotMissing: true,
          highlightCleared: true,
          provenance: { highlight: { layer: 'direct-run', sourceValue: 'none', action: 'clear' } },
        },
        'inherited-hl-run': {
          sourceHighlight: null,
          effectiveHighlight: 'yellow',
          effectiveHighlightRgb: 'FFFF00',
          provenance: { highlight: { layer: 'paragraph-style', styleId: 'ParaYellow', sourceValue: 'yellow' } },
        },
      },
      expect: { ...L1_NO_CSS, noneIsNotMissing: true },
    }),
  );

  out.push(
    fx({
      id: 'ST-07',
      file: 'paragraph-mark-30pt-body-12pt.docx',
      variable: 'pPr/rPr sz=60 (30pt); body run sz=24 (12pt)',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          {
            markRPr: { sz: '60', color: { val: 'FF0000' } },
            runs: [{ text: 'BodyTwelve', rPr: { sz: '24', color: { val: '000000' } } }],
          },
          {
            markRPr: { sz: '60', color: { val: 'FF0000' } },
            runs: [{ text: 'BodyNoDirectRpr' }],
          },
        ],
      }),
      styles: stylesXml({
        docDefaults: { sz: '24', color: { val: '000000' } },
        styles: [{ type: 'paragraph', styleId: 'Normal', name: 'Normal', default: true }],
      }),
      objects: [
        loc('body-direct', { paraIndex: 0, runIndex: 0, text: 'BodyTwelve', rPr: { sz: '24', color: { val: '000000' } } }),
        loc('body-no-rpr', { paraIndex: 1, runIndex: 0, text: 'BodyNoDirectRpr', rPr: null }),
      ],
      expect: {
        ...L1_NO_CSS,
        paragraphMark: { sourceSizeHalfPoints: '60', effectiveSizePt: 30, appliesTo: 'paragraph-mark-glyph-only' },
        mustNotCopyParagraphMarkOntoBody: true,
      },
      expectByObjectId: {
        'body-direct': { sourceSizeHalfPoints: '24', effectiveSizePt: 12, effectiveColorRgb: '000000' },
        'body-no-rpr': {
          sourceSizeHalfPoints: null,
          effectiveSizePt: 12,
          provenance: { size: { layer: 'docDefaults', sourceValue: '24' } },
          mustNotBe30pt: true,
        },
      },
    }),
  );

  const numRpr = { sz: '48', color: { val: 'FF0000' } };
  const listBody = { sz: '24', color: { val: '000000' } };
  out.push(
    fx({
      id: 'ST-08',
      file: 'numbering-symbol-24pt-red-body-12pt-black.docx',
      variable: 'numbering lvl rPr 24pt red; list body 12pt black',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          { numPr: { ilvl: '0', numId: '1' }, runs: [{ text: 'ListBodyBlack', rPr: listBody }] },
        ],
      }),
      styles: baseStyles(),
      numbering: numberingXml({ start: 1, ilvl: 0, rPr: numRpr }),
      objects: [loc('list-body', { paraIndex: 0, runIndex: 0, text: 'ListBodyBlack', rPr: listBody })],
      expect: {
        ...L1_NO_CSS,
        text: 'ListBodyBlack',
        numbering: {
          numId: '1',
          ilvl: '0',
          start: 1,
          lvlText: '%1.',
          symbolSourceSizeHalfPoints: '48',
          symbolEffectiveSizePt: 24,
          symbolColorVal: 'FF0000',
          appliesTo: 'numbering-glyph-only',
        },
        body: { sourceSizeHalfPoints: '24', effectiveSizePt: 12, effectiveColorRgb: '000000' },
        bodyMustNotInheritNumberingSymbolRpr: true,
        listStartAndLevelUnchanged: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-09',
      file: 'linked-style-is-not-basedon.docx',
      variable: 'linked paragraph/character pair with conflicting size/color',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          { pStyle: 'LinkedPara', runs: [{ text: 'ParaHalfOnly' }] },
          { pStyle: 'Normal', runs: [{ text: 'CharHalfOnly', rPr: { rStyle: 'LinkedChar' } }] },
        ],
      }),
      styles: baseStyles({
        extra: [
          {
            type: 'paragraph',
            styleId: 'LinkedPara',
            name: 'Linked Para',
            basedOn: 'Normal',
            link: 'LinkedChar',
            rPr: { sz: '32', color: { val: 'FF0000' } },
          },
          {
            type: 'character',
            styleId: 'LinkedChar',
            name: 'Linked Char',
            link: 'LinkedPara',
            rPr: { sz: '20', color: { val: '0000FF' } },
          },
        ],
      }),
      objects: [
        loc('para-half', { paraIndex: 0, runIndex: 0, text: 'ParaHalfOnly', rPr: null }),
        loc('char-half', { paraIndex: 1, runIndex: 0, text: 'CharHalfOnly', rPr: { rStyle: 'LinkedChar' } }),
      ],
      expect: {
        ...L1_NO_CSS,
        linkIsNotBasedOn: true,
        mustNotFollowLinkAsInheritance: true,
        mustNotReportCycleFromMutualLink: true,
      },
      expectByObjectId: {
        'para-half': {
          effectiveSizePt: 16,
          effectiveColorRgb: 'FF0000',
          provenance: { size: { layer: 'paragraph-style', styleId: 'LinkedPara' } },
          mustNotUseLinkedChar: true,
        },
        'char-half': {
          effectiveSizePt: 10,
          effectiveColorRgb: '0000FF',
          provenance: { size: { layer: 'character-style', styleId: 'LinkedChar' } },
          mustNotUseLinkedPara: true,
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-10',
      file: 'missing-basedon-parent.docx',
      variable: 'style basedOn points at a missing styleId; own sz still usable',
      layer: 'L2',
      document: documentXml({ paragraphs: [{ pStyle: 'OrphanChild', runs: [{ text: 'OrphanHasOwnSize' }] }] }),
      styles: baseStyles({
        extra: [
          {
            type: 'paragraph',
            styleId: 'OrphanChild',
            name: 'Orphan Child',
            basedOn: 'DoesNotExist',
            rPr: { sz: '26', color: { val: '226688' } },
          },
        ],
      }),
      objects: [loc('orphan-run', { paraIndex: 0, runIndex: 0, text: 'OrphanHasOwnSize', rPr: null })],
      expect: {
        ...L1_NO_CSS,
        text: 'OrphanHasOwnSize',
        missingParentStyleId: 'DoesNotExist',
        treatMissingParentAsRoot: true,
        diagnosticCode: 'DOCX_STYLE_PARENT_MISSING',
        effectiveSizePt: 13,
        effectiveColorRgb: '226688',
        ownValuesStillApply: true,
        strictMode: 'fail',
        lenientMode: 'degrade-with-diagnostic',
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-11',
      file: 'style-cycle-a-b-a.docx',
      variable: 'paragraph styles CycleA↔CycleB basedOn cycle',
      layer: 'L2',
      document: documentXml({ paragraphs: [{ pStyle: 'CycleA', runs: [{ text: 'CycleText' }] }] }),
      styles: baseStyles({
        extra: [
          { type: 'paragraph', styleId: 'CycleA', name: 'Cycle A', basedOn: 'CycleB', rPr: { sz: '48', color: { val: 'FF0000' } } },
          { type: 'paragraph', styleId: 'CycleB', name: 'Cycle B', basedOn: 'CycleA', rPr: { sz: '20', color: { val: '0000FF' } } },
        ],
      }),
      objects: [loc('cycle-run', { paraIndex: 0, runIndex: 0, text: 'CycleText', rPr: null })],
      expect: {
        ...L1_NO_CSS,
        text: 'CycleText',
        cycleDetected: true,
        sourceChain: ['CycleA', 'CycleB', 'CycleA'],
        mustTerminateInBoundedTime: true,
        noStackOverflow: true,
        doNotInventCycleWinner: true,
        diagnosticCode: 'DOCX_STYLE_CYCLE',
      },
    }),
  );

  const deepStyles = [];
  for (let i = 0; i < 130; i += 1) {
    const id = `Deep${String(i).padStart(3, '0')}`;
    const next = `Deep${String(i + 1).padStart(3, '0')}`;
    deepStyles.push({
      type: 'paragraph',
      styleId: id,
      name: id,
      basedOn: i === 129 ? 'Normal' : next,
      rPr: i === 129 ? { sz: '28', color: { val: '135791' } } : undefined,
    });
  }
  out.push(
    fx({
      id: 'ST-11-depth',
      file: 'style-chain-depth-130.docx',
      variable: 'basedOn chain of 130 styles (over typical depth budget 128)',
      layer: 'L2',
      parameterizedOf: 'ST-11',
      document: documentXml({ paragraphs: [{ pStyle: 'Deep000', runs: [{ text: 'DeepChain' }] }] }),
      styles: baseStyles({ extra: deepStyles }),
      objects: [loc('deep-run', { paraIndex: 0, runIndex: 0, text: 'DeepChain', rPr: null })],
      expect: {
        ...L1_NO_CSS,
        text: 'DeepChain',
        chainLength: 130,
        depthBudgetDefault: 128,
        mustTerminateInBoundedTime: true,
        diagnosticCode: 'DOCX_STYLE_DEPTH',
        leafSizeHalfPointsIfFullyWalked: '28',
      },
    }),
  );

  const wholeRpr = { sz: '24', color: { val: '000000' } };
  const firstRowRpr = { sz: '28', color: { val: '0000FF' } };
  const lastRowRpr = { sz: '32', color: { val: '00AA00' } };
  const firstColRpr = { sz: '36', color: { val: 'FF0000' } };
  const lastColRpr = { sz: '20', color: { val: '800080' } };
  const condRegions = {
    firstRow: firstRowRpr,
    lastRow: lastRowRpr,
    firstCol: firstColRpr,
    lastCol: lastColRpr,
  };

  function st12(id, file, variable, look, apply, extraExpect) {
    const objects = cellObjects(id.toLowerCase(), null);
    const expectByObjectId = {};
    for (let r = 1; r <= 3; r += 1) {
      for (let c = 1; c <= 3; c += 1) {
        const oid = `${id.toLowerCase()}-r${r}c${c}`;
        const isFirstRow = r === 1;
        const isLastRow = r === 3;
        const isFirstCol = c === 1;
        const isLastCol = c === 3;
        let layer = 'table-style-whole';
        let rPr = wholeRpr;
        if (apply === 'firstRow' && isFirstRow) {
          layer = 'table-style-firstRow';
          rPr = firstRowRpr;
        } else if (apply === 'lastRow' && isLastRow) {
          layer = 'table-style-lastRow';
          rPr = lastRowRpr;
        } else if (apply === 'firstCol' && isFirstCol) {
          layer = 'table-style-firstCol';
          rPr = firstColRpr;
        } else if (apply === 'lastCol' && isLastCol) {
          layer = 'table-style-lastCol';
          rPr = lastColRpr;
        } else if (apply === 'whole') {
          layer = 'table-style-whole';
          rPr = wholeRpr;
        }
        expectByObjectId[oid] = {
          text: `R${r}C${c}`,
          sourceSizeHalfPoints: null,
          effectiveSizePt: hpToPt(rPr.sz),
          effectiveColorRgb: rPr.color.val,
          provenance: { size: { layer }, color: { layer } },
          mustNotUseNthChild: true,
        };
      }
    }
    out.push(
      fx({
        id,
        file,
        variable,
        layer: 'L2',
        parameterizedOf: id.startsWith('ST-12-') ? 'ST-12' : undefined,
        document: documentXml({ paragraphs: [{ table: grid3(look, null) }] }),
        styles: baseStyles({ extra: [tableStyle({ whole: wholeRpr, regions: condRegions })] }),
        objects,
        expect: { ...L1_NO_CSS, mustNotUseNthChild: true, tblLook: look, ...(extraExpect || {}) },
        expectByObjectId,
      }),
    );
  }

  st12('ST-12-whole-table', 'table-whole.docx', 'table style whole-table rPr only (conditionals disabled)', {
    firstRow: 0,
    lastRow: 0,
    firstColumn: 0,
    lastColumn: 0,
    noHBand: 1,
    noVBand: 1,
  }, 'whole');
  st12('ST-12-first-row', 'table-first-row.docx', 'tblLook firstRow on; first-row cells 14pt blue', {
    firstRow: 1,
    lastRow: 0,
    firstColumn: 0,
    lastColumn: 0,
    noHBand: 1,
    noVBand: 1,
  }, 'firstRow');
  st12('ST-12-last-row', 'table-last-row.docx', 'tblLook lastRow on; last-row cells 16pt green', {
    firstRow: 0,
    lastRow: 1,
    firstColumn: 0,
    lastColumn: 0,
    noHBand: 1,
    noVBand: 1,
  }, 'lastRow');
  st12('ST-12-first-column', 'table-first-column.docx', 'tblLook firstColumn on; first-col cells 18pt red', {
    firstRow: 0,
    lastRow: 0,
    firstColumn: 1,
    lastColumn: 0,
    noHBand: 1,
    noVBand: 1,
  }, 'firstCol');
  st12('ST-12-last-column', 'table-last-column.docx', 'tblLook lastColumn on; last-col cells 10pt purple', {
    firstRow: 0,
    lastRow: 0,
    firstColumn: 0,
    lastColumn: 1,
    noHBand: 1,
    noVBand: 1,
  }, 'lastCol');

  const directCellRpr = { sz: '20', color: { val: 'FF9900' } };
  const st12directRows = [];
  for (let r = 1; r <= 3; r += 1) {
    const row = [];
    for (let c = 1; c <= 3; c += 1) {
      const text = `R${r}C${c}`;
      row.push({ text, rPr: r === 1 && c === 2 ? directCellRpr : null });
    }
    st12directRows.push(row);
  }
  out.push(
    fx({
      id: 'ST-12-direct-override',
      file: 'table-first-row-direct-override.docx',
      variable: 'firstRow on; R1C2 has direct 10pt orange which wins over table firstRow',
      layer: 'L2',
      parameterizedOf: 'ST-12',
      document: documentXml({
        paragraphs: [
          {
            table: {
              styleId: 'CondTable',
              tblLook: { firstRow: 1, lastRow: 0, firstColumn: 0, lastColumn: 0, noHBand: 1, noVBand: 1 },
              cols: ['1440', '1440', '1440'],
              rows: st12directRows,
            },
          },
        ],
      }),
      styles: baseStyles({ extra: [tableStyle({ whole: wholeRpr, regions: condRegions })] }),
      objects: [
        loc('r1c1', { paraIndex: 0, text: 'R1C1', rPr: null, table: 0, cell: { row: 0, col: 0 } }),
        loc('r1c2-direct', { paraIndex: 0, text: 'R1C2', rPr: directCellRpr, table: 0, cell: { row: 0, col: 1 } }),
        loc('r2c2', { paraIndex: 0, text: 'R2C2', rPr: null, table: 0, cell: { row: 1, col: 1 } }),
      ],
      expect: { ...L1_NO_CSS, directWinsOverTableConditional: true, mustNotUseNthChild: true },
      expectByObjectId: {
        r1c1: { effectiveSizePt: 14, effectiveColorRgb: '0000FF', provenance: { size: { layer: 'table-style-firstRow' } } },
        'r1c2-direct': {
          sourceSizeHalfPoints: '20',
          effectiveSizePt: 10,
          effectiveColorRgb: 'FF9900',
          provenance: { size: { layer: 'direct-run' }, color: { layer: 'direct-run' } },
        },
        r2c2: { effectiveSizePt: 12, effectiveColorRgb: '000000', provenance: { size: { layer: 'table-style-whole' } } },
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-12',
      file: 'table-all-conditionals.docx',
      variable: '3x3 with first/last row/col enabled; intersection cells do not invent a winner',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          {
            table: grid3(
              { firstRow: 1, lastRow: 1, firstColumn: 1, lastColumn: 1, noHBand: 1, noVBand: 1 },
              null,
            ),
          },
        ],
      }),
      styles: baseStyles({ extra: [tableStyle({ whole: wholeRpr, regions: condRegions })] }),
      objects: cellObjects('st-12', null),
      expect: {
        ...L1_NO_CSS,
        parameterizedAs: [
          'ST-12-whole-table',
          'ST-12-first-row',
          'ST-12-last-row',
          'ST-12-first-column',
          'ST-12-last-column',
          'ST-12-direct-override',
        ],
        isoConditionalOrder: ['whole', 'bandCols', 'bandRows', 'firstLastRow', 'firstLastCol', 'corners'],
        intersectionCellsDoNotInventWinner: true,
        uniqueCells: {
          r1c2: { regions: ['firstRow'], effectiveSizePt: 14, effectiveColorRgb: '0000FF' },
          r2c1: { regions: ['firstCol'], effectiveSizePt: 18, effectiveColorRgb: 'FF0000' },
          r2c2: { regions: ['whole'], effectiveSizePt: 12, effectiveColorRgb: '000000' },
          r2c3: { regions: ['lastCol'], effectiveSizePt: 10, effectiveColorRgb: '800080' },
          r3c2: { regions: ['lastRow'], effectiveSizePt: 16, effectiveColorRgb: '00AA00' },
        },
        unverifiedIntersection: {
          r1c1: { regions: ['firstRow', 'firstCol'] },
          r1c3: { regions: ['firstRow', 'lastCol'] },
          r3c1: { regions: ['lastRow', 'firstCol'] },
          r3c3: { regions: ['lastRow', 'lastCol'] },
        },
      },
    }),
  );

  const band1 = { sz: '24', color: { val: '0000FF' } };
  const band2 = { sz: '24', color: { val: '00AA00' } };
  const nw = { sz: '28', color: { val: 'FF0000' } };
  const bandRows = [];
  for (let r = 1; r <= 4; r += 1) {
    bandRows.push([
      { text: `B${r}C1` },
      { text: `B${r}C2` },
    ]);
  }
  out.push(
    fx({
      id: 'ST-13',
      file: 'table-row-banding.docx',
      variable: 'row banding on, header/first-col off; band1Horz odd rows, band2Horz even rows',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          {
            table: {
              styleId: 'BandTable',
              tblLook: { firstRow: 0, lastRow: 0, firstColumn: 0, lastColumn: 0, noHBand: 0, noVBand: 1 },
              cols: ['1440', '1440'],
              rows: bandRows,
            },
          },
        ],
      }),
      styles: baseStyles({
        extra: [
          {
            type: 'table',
            styleId: 'BandTable',
            name: 'Band Table',
            rPr: wholeRpr,
            tblStylePr: [
              { type: 'band1Horz', rPr: band1 },
              { type: 'band2Horz', rPr: band2 },
            ],
          },
        ],
      }),
      objects: [
        loc('b1c1', { text: 'B1C1', table: 0, cell: { row: 0, col: 0 }, rPr: null }),
        loc('b2c1', { text: 'B2C1', table: 0, cell: { row: 1, col: 0 }, rPr: null }),
      ],
      expect: {
        ...L1_NO_CSS,
        bandingModel: 'ISO odd/even row banding; row 1 is odd → band1Horz',
        tblLookOmitsFirstRow: true,
      },
      expectByObjectId: {
        b1c1: { effectiveColorRgb: '0000FF', provenance: { color: { layer: 'table-style-band1Horz' } } },
        b2c1: { effectiveColorRgb: '00AA00', provenance: { color: { layer: 'table-style-band2Horz' } } },
      },
    }),
  );

  out.push(
    fx({
      id: 'ST-13-corners',
      file: 'table-corners-nw.docx',
      variable: 'nwCell vs firstRow/firstCol; ISO corners override first/last row/col',
      layer: 'L2',
      parameterizedOf: 'ST-13',
      document: documentXml({
        paragraphs: [
          {
            table: grid3(
              { firstRow: 1, lastRow: 0, firstColumn: 1, lastColumn: 0, noHBand: 1, noVBand: 1 },
              null,
            ),
          },
        ],
      }),
      styles: baseStyles({
        extra: [
          tableStyle({
            whole: wholeRpr,
            regions: { firstRow: firstRowRpr, firstCol: firstColRpr, nwCell: nw },
          }),
        ],
      }),
      objects: [
        loc('nw', { text: 'R1C1', table: 0, cell: { row: 0, col: 0 }, rPr: null }),
        loc('first-row-mid', { text: 'R1C2', table: 0, cell: { row: 0, col: 1 }, rPr: null }),
        loc('first-col-mid', { text: 'R2C1', table: 0, cell: { row: 1, col: 0 }, rPr: null }),
      ],
      expect: {
        ...L1_NO_CSS,
        isoCornersWinOverFirstRowAndFirstCol: true,
      },
      expectByObjectId: {
        nw: { effectiveSizePt: 14, effectiveColorRgb: 'FF0000', provenance: { color: { layer: 'table-style-nwCell' } } },
        'first-row-mid': { effectiveSizePt: 14, effectiveColorRgb: '0000FF', provenance: { color: { layer: 'table-style-firstRow' } } },
        'first-col-mid': { effectiveSizePt: 18, effectiveColorRgb: 'FF0000', provenance: { color: { layer: 'table-style-firstCol' } } },
      },
    }),
  );

  const innerTable = tableXml({
    styleId: 'InnerTable',
    tblLook: { firstRow: 1, lastRow: 0, firstColumn: 0, lastColumn: 0, noHBand: 1, noVBand: 1 },
    cols: ['1200', '1200'],
    rows: [
      [{ text: 'IN-R1C1' }, { text: 'IN-R1C2' }],
      [{ text: 'IN-R2C1' }, { text: 'IN-R2C2' }],
    ],
  });
  out.push(
    fx({
      id: 'ST-14',
      file: 'merged-and-nested-tables.docx',
      variable: 'outer merged cells + nested table with its own firstRow style',
      layer: 'L2',
      document: documentXml({
        extraBody: `<w:tbl>
<w:tblPr><w:tblStyle w:val="OuterTable"/>${tblLookXml({ firstRow: 1, lastRow: 0, firstColumn: 1, lastColumn: 0, noHBand: 1, noVBand: 1 })}</w:tblPr>
<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
<w:tr>
<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${paraXml({ runs: [{ text: 'OUT-R1C1SPAN' }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'OUT-R1C3' }] })}</w:tc>
</w:tr>
<w:tr>
<w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>${paraXml({ runs: [{ text: 'OUT-R2C1VMERGE' }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'OUT-R2C2' }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'OUT-R2C3' }] })}${innerTable}</w:tc>
</w:tr>
<w:tr>
<w:tc><w:tcPr><w:vMerge w:val="continue"/></w:tcPr>${paraXml({ runs: [{ text: '' }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'OUT-R3C2' }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'OUT-R3C3' }] })}</w:tc>
</w:tr>
</w:tbl>`,
      }),
      styles: baseStyles({
        extra: [
          tableStyle({ whole: wholeRpr, regions: { firstRow: firstRowRpr, firstCol: firstColRpr } }),
          {
            type: 'table',
            styleId: 'OuterTable',
            name: 'Outer Table',
            rPr: wholeRpr,
            tblStylePr: [
              { type: 'firstRow', rPr: firstRowRpr },
              { type: 'firstCol', rPr: firstColRpr },
            ],
          },
          {
            type: 'table',
            styleId: 'InnerTable',
            name: 'Inner Table',
            rPr: { sz: '20', color: { val: '666666' } },
            tblStylePr: [{ type: 'firstRow', rPr: { sz: '22', color: { val: 'FF00AA' } } }],
          },
        ],
      }),
      objects: [
        loc('out-span', { text: 'OUT-R1C1SPAN', table: 0, cell: { row: 0, col: 0, gridSpan: 2 } }),
        loc('out-r2c1', { text: 'OUT-R2C1VMERGE', table: 0, cell: { row: 1, col: 0, vMerge: 'restart' } }),
        loc('in-r1c1', { text: 'IN-R1C1', table: 1, cell: { row: 0, col: 0 } }),
        loc('in-r2c1', { text: 'IN-R2C1', table: 1, cell: { row: 1, col: 0 } }),
      ],
      expect: {
        ...L1_NO_CSS,
        gridUsesTableCoordinatesNotNthChild: true,
        mergedCellGridSpan: { 'OUT-R1C1SPAN': { row: 0, col: 0, gridSpan: 2 } },
        vMerge: { 'OUT-R2C1VMERGE': { restartRow: 1, continueRow: 2, col: 0 } },
        innerTableDoesNotInheritOuterFirstCol: true,
      },
      expectByObjectId: {
        'out-span': { effectiveColorRgb: '0000FF', note: 'first row of outer (span occupies col0-col1)' },
        'out-r2c1': { effectiveColorRgb: 'FF0000', note: 'first column of outer, not first row' },
        'in-r1c1': { effectiveColorRgb: 'FF00AA', provenance: { color: { layer: 'inner-table-firstRow' } } },
        'in-r2c1': { effectiveColorRgb: '666666', provenance: { color: { layer: 'inner-table-whole' } } },
      },
    }),
  );

  const sharedStyle = { type: 'paragraph', styleId: 'SharedLook', name: 'Shared Look', basedOn: 'Normal', rPr: { sz: '24', color: { val: '222222' } } };
  out.push(
    fx({
      id: 'ST-15',
      file: 'body-and-footnote-same-style-id.docx',
      variable: 'body and footnote both use SharedLook with different direct rPr',
      layer: 'L2',
      document: documentXml({
        paragraphs: [
          {
            pStyle: 'SharedLook',
            runs: [
              { text: 'BodyFourteen', rPr: { sz: '28', color: { val: 'AA0000' } } },
              { footnoteReference: '1' },
            ],
          },
        ],
      }),
      styles: baseStyles({ extra: [sharedStyle] }),
      footnotes: notesXml('footnote', [
        {
          id: '1',
          pStyle: 'SharedLook',
          runs: [{ text: 'NoteTen', rPr: { sz: '20', color: { val: '0000AA' } } }],
        },
      ]),
      objects: [
        loc('body-shared', { paraIndex: 0, runIndex: 0, text: 'BodyFourteen', rPr: { sz: '28', color: { val: 'AA0000' } } }),
        loc('note-shared', {
          part: 'word/footnotes.xml',
          paraIndex: 0,
          runIndex: 0,
          text: 'NoteTen',
          rPr: { sz: '20', color: { val: '0000AA' } },
          note: 'footnote',
        }),
      ],
      expect: { ...L1_NO_CSS, sameStyleIdDifferentScopes: true, mustNotMatchByBodyOrder: true },
      expectByObjectId: {
        'body-shared': {
          contextParagraphStyleId: 'SharedLook',
          sourcePart: 'word/document.xml',
          effectiveSizePt: 14,
          effectiveColorRgb: 'AA0000',
          provenance: { size: { layer: 'direct-run' } },
        },
        'note-shared': {
          contextParagraphStyleId: 'SharedLook',
          sourcePart: 'word/footnotes.xml',
          effectiveSizePt: 10,
          effectiveColorRgb: '0000AA',
          provenance: { size: { layer: 'direct-run' } },
        },
      },
    }),
  );

  function st16(id, file, color, sz, text) {
    out.push(
      fx({
        id,
        file,
        variable: `document ${id.slice(-1)} defines style Body as ${hpToPt(sz)}pt ${color}`,
        layer: 'L2',
        parameterizedOf: 'ST-16',
        document: documentXml({ paragraphs: [{ pStyle: 'Body', runs: [{ text }] }] }),
        styles: baseStyles({
          extra: [{ type: 'paragraph', styleId: 'Body', name: 'Body', basedOn: 'Normal', rPr: { sz, color: { val: color } } }],
        }),
        objects: [loc(`${id.toLowerCase()}-run`, { paraIndex: 0, runIndex: 0, text, rPr: null })],
        expect: {
          ...L1_NO_CSS,
          text,
          contextParagraphStyleId: 'Body',
          effectiveSizePt: hpToPt(sz),
          effectiveColorRgb: color,
          cacheKeyMustIncludeDocumentIdentity: true,
        },
      }),
    );
  }
  st16('ST-16-A', 'cache-isolation-a.docx', 'FF0000', '24', 'DocA-BodyRed12');
  st16('ST-16-B', 'cache-isolation-b.docx', '0000FF', '48', 'DocB-BodyBlue24');
  out.push(
    fx({
      id: 'ST-16',
      file: null,
      skipZip: true,
      variable: 'sequential conversion of ST-16-A then ST-16-B; same styleId Body, different defs',
      layer: 'L2',
      extraFiles: {
        'pair.json': { a: 'tests/fixtures/ST-16-A/cache-isolation-a.docx', b: 'tests/fixtures/ST-16-B/cache-isolation-b.docx' },
      },
      objects: [],
      expect: {
        convertSequence: ['ST-16-A', 'ST-16-B'],
        bMustNotReuseAEffectiveValues: true,
        cacheKeyMustIncludeDocumentIdentityAndProtocolAndProfile: true,
        a: { effectiveSizePt: 12, effectiveColorRgb: 'FF0000' },
        b: { effectiveSizePt: 24, effectiveColorRgb: '0000FF' },
      },
    }),
  );

  // --- FONT ---
  const font01 = { rFonts: { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '楷体' }, sz: '24' };
  out.push(
    directRun('Hello中文', font01, {
      id: 'FONT-01',
      file: 'ascii-eastasia-mixed.docx',
      variable: 'one run Hello中文 with ascii=Times New Roman, eastAsia=楷体',
      layer: 'L3',
      oid: 'mixed-run',
      expect: {
        ...L1_NO_CSS,
        text: 'Hello中文',
        codePoints: Array.from('Hello中文').map((ch) => ch.codePointAt(0)),
        sourceFontAscii: 'Times New Roman',
        sourceFontEastAsia: '楷体',
        slotsPreserved: true,
        mustNotOnlyCheckTwoFontNamesExist: true,
        characterSequenceUnchanged: true,
      },
    }),
  );

  const font02text = 'caféΑβ±';
  const font02 = { rFonts: { ascii: 'Times New Roman', hAnsi: 'Arial', eastAsia: '宋体' }, sz: '24' };
  out.push(
    directRun(font02text, font02, {
      id: 'FONT-02',
      file: 'hansi-extended-greek.docx',
      variable: 'Latin extended + Greek + symbols with ascii vs hAnsi slots',
      layer: 'L3',
      oid: 'hansi-run',
      expect: {
        ...L1_NO_CSS,
        text: font02text,
        codePoints: Array.from(font02text).map((ch) => ch.codePointAt(0)),
        sourceFontAscii: 'Times New Roman',
        sourceFontHAnsi: 'Arial',
        sourceFontEastAsia: '宋体',
        routing: {
          note: 'P0 preserves four slots + hint/lang; exact Latin-1 vs hAnsi table is ISO §17.3.2.26',
          declaredSlots: { ascii: 'Times New Roman', hAnsi: 'Arial', eastAsia: '宋体' },
        },
        symbolsMustNotDrop: true,
      },
    }),
  );

  const font03 = {
    rFonts: { ascii: 'Times New Roman', cs: 'Traditional Arabic', cstheme: undefined, hint: 'cs' },
    sz: '24',
    szCs: '28',
    cs: true,
    lang: { val: 'en-US', bidi: 'ar-SA' },
  };
  out.push(
    directRun('مرحبا Hello', font03, {
      id: 'FONT-03',
      file: 'cs-hint-arabic.docx',
      variable: 'Arabic + Latin with cs flag, hint=cs, lang bidi, szCs',
      layer: 'L3',
      oid: 'cs-run',
      expect: {
        ...L1_NO_CSS,
        text: 'مرحبا Hello',
        sourceFontCs: 'Traditional Arabic',
        sourceHint: 'cs',
        sourceLangBidi: 'ar-SA',
        sourceCsFlag: true,
        sourceSizeHalfPoints: '24',
        sourceSizeCsHalfPoints: '28',
        mustNotBreakArabicShapingByPerGlyphSpansUnlessRequired: true,
      },
    }),
  );

  const font04 = {
    rFonts: {
      ascii: 'Consolas',
      asciiTheme: 'minorAscii',
      hAnsi: 'Consolas',
      hAnsiTheme: 'minorHAnsi',
      eastAsia: '宋体',
      eastAsiaTheme: 'minorEastAsia',
    },
    sz: '24',
    lang: { val: 'en-US', eastAsia: 'zh-CN' },
  };
  out.push(
    fx({
      id: 'FONT-04',
      file: 'theme-font-major-minor.docx',
      variable: 'same rFonts element has explicit names and theme tokens; Chinese themeFontLang',
      layer: 'L3',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'ThemeFont中文', rPr: font04 }] }] }),
      styles: baseStyles(),
      theme: themeXml(),
      settings: settingsXml({ themeFontLang: { val: 'en-US', eastAsia: 'zh-CN', bidi: 'ar-SA' } }),
      objects: [loc('theme-font-run', { paraIndex: 0, runIndex: 0, text: 'ThemeFont中文', rPr: font04 })],
      expect: {
        ...L1_NO_CSS,
        text: 'ThemeFont中文',
        sourceFontAscii: 'Consolas',
        sourceFontAsciiTheme: 'minorAscii',
        sourceFontEastAsia: '宋体',
        sourceFontEastAsiaTheme: 'minorEastAsia',
        isoSameElementThemeSupersedesExplicit: true,
        mustNotUseExplicitAlwaysWinsSimplification: true,
        resolvedAsciiFace: 'Calibri',
        resolvedAsciiProvenance: 'theme:minorAscii',
        resolvedEastAsiaFace: '楷体',
        resolvedEastAsiaProvenance: 'theme:minorEastAsia',
        themeFontLangEastAsia: 'zh-CN',
      },
    }),
  );

  out.push(
    fx({
      id: 'FONT-05',
      file: 'theme-font-missing-part.docx',
      variable: 'asciiTheme=minorAscii but package has no theme part',
      layer: 'L3',
      document: documentXml({
        paragraphs: [
          {
            runs: [
              {
                text: 'UnresolvedThemeFont',
                rPr: { rFonts: { asciiTheme: 'minorAscii', ascii: 'Consolas' }, sz: '24' },
              },
            ],
          },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('missing-theme-font', {
          paraIndex: 0,
          runIndex: 0,
          text: 'UnresolvedThemeFont',
          rPr: { rFonts: { asciiTheme: 'minorAscii', ascii: 'Consolas' }, sz: '24' },
        }),
      ],
      expect: {
        ...L1_NO_CSS,
        text: 'UnresolvedThemeFont',
        sourceFontAsciiTheme: 'minorAscii',
        sourceFontAscii: 'Consolas',
        keepUnresolvedThemeToken: true,
        mustNotForgeCalibriAsPreservedSource: true,
        fallback: { recorded: true, mayUseExplicitAsciiIfPolicySaysSo: 'Consolas' },
        diagnosticCode: 'DOCX_THEME_UNRESOLVED',
      },
    }),
  );

  out.push(
    directRun('ReaderVsSource', { rFonts: { ascii: 'Papyrus', hAnsi: 'Papyrus' }, sz: '24', color: { val: '123456' } }, {
      id: 'FONT-06',
      file: 'source-and-reader-font-modes.docx',
      variable: 'same file run under font mode source and reader',
      layer: 'L3',
      oid: 'mode-run',
      expect: {
        ...L1_NO_CSS,
        text: 'ReaderVsSource',
        sourceFontAscii: 'Papyrus',
        sourceSizeHalfPoints: '24',
        modes: {
          source: { cssMayIncludeOriginalFamily: true, contentUnchanged: true, sizeUnchanged: true },
          reader: { mustNotForceOriginalFamily: true, contentUnchanged: true, sizeUnchanged: true },
        },
      },
    }),
  );

  const font07 = 'e\u0301 👨‍👩‍👧 \u263A\uFE0E \u{20000}';
  const font07rpr = { rFonts: { ascii: 'Times New Roman', eastAsia: '楷体', hAnsi: 'Times New Roman' }, sz: '24' };
  out.push(
    directRun(font07, font07rpr, {
      id: 'FONT-07',
      file: 'grapheme-clusters.docx',
      variable: 'combining accent, ZWJ emoji, variation selector, CJK ext (U+20000)',
      layer: 'L3',
      oid: 'grapheme-run',
      expect: {
        ...L1_NO_CSS,
        text: font07,
        codePoints: Array.from(font07).map((ch) => ch.codePointAt(0)),
        graphemesMustNotSplit: ['e\u0301', '👨‍👩‍👧', '\u263A\uFE0E', '\u{20000}'],
        surrogatePairsMustStayIntact: true,
        codePointSequenceMatchesSource: true,
      },
    }),
  );

  const font08 = { rFonts: { ascii: 'Times New Roman', eastAsia: '楷体' }, sz: '24' };
  out.push(
    directRun('中文English中文العربية', font08, {
      id: 'FONT-08',
      file: 'script-switching.docx',
      variable: 'CJK/Latin/Arabic in one run; avoid per-character spans that break shaping',
      layer: 'L3',
      oid: 'script-run',
      expect: {
        ...L1_NO_CSS,
        text: '中文English中文العربية',
        keepContinuousRunsWherePossible: true,
        mustNotEmitPerCharacterSpans: true,
        capabilityLimit: 'shaping-preserving segmentation only',
      },
    }),
  );

  const evilFont = 'x"; color:red;}@import url(https://evil.example/);body{background:url(javascript:alert(1))}/*';
  const font09 = { rFonts: { ascii: evilFont, hAnsi: evilFont }, sz: '24' };
  out.push(
    directRun('EscapedFamily', font09, {
      id: 'FONT-09',
      file: 'font-name-css-injection.docx',
      variable: 'font name contains quotes, semicolon, @import and url() CSS injection',
      layer: 'L3',
      oid: 'evil-font-run',
      expect: {
        ...L1_NO_CSS,
        text: 'EscapedFamily',
        sourceFontAscii: evilFont,
        cssParserMustSeeSingleFontFamilyDeclaration: true,
        cssMustNotContain: ['url(', '@import', 'javascript:', 'expression(', 'background:'],
        noNewCssRules: true,
        noEventHandlers: true,
      },
    }),
  );

  // --- SIZE ---
  out.push(
    directRun('HalfPointTenFive', { sz: '21' }, {
      id: 'SIZE-01',
      file: 'sz-21-base-12.docx',
      variable: 'sz=21 (10.5pt) against specified 12pt body base',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      oid: 'sz21-run',
      tolerance: { ratio: 0.0001 },
      expect: {
        ...L1_NO_CSS,
        text: 'HalfPointTenFive',
        sourceSizeHalfPoints: '21',
        effectiveSizePt: 10.5,
        relativeRatio: 0.875,
        cssFontSize: '0.875rem',
        derivation: 'ISO ST_HpsMeasure: 21 half-points / 2 = 10.5 pt; 10.5/12 = 0.875',
      },
    }),
  );

  out.push(
    directRun('UserOnePointTwo', { sz: '24' }, {
      id: 'SIZE-02',
      file: 'sz-24-base-10.docx',
      variable: 'sz=24 (12pt) against specified 10pt body base → ratio 1.2',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 10,
      oid: 'sz24-run',
      tolerance: { ratio: 0.0001 },
      expect: {
        ...L1_NO_CSS,
        text: 'UserOnePointTwo',
        sourceSizeHalfPoints: '24',
        effectiveSizePt: 12,
        relativeRatio: 1.2,
        cssFontSize: '1.2rem',
        relativeValuesOnlyFromFilter: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-03',
      file: 'size-18pt-title.docx',
      variable: 'Heading1 18pt vs specified 12pt base, root-rem',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      tolerance: { ratio: 0.0001 },
      document: documentXml({
        paragraphs: [
          { pStyle: 'Heading1', runs: [{ text: 'Eighteen Point Title', rPr: { sz: '36' } }] },
          { pStyle: 'Normal', runs: [{ text: 'Twelve point body.', rPr: { sz: '24' } }] },
        ],
      }),
      styles: baseStyles({ heading1Rpr: { b: true, sz: '36' } }),
      objects: [
        loc('title-run', { paraIndex: 0, runIndex: 0, text: 'Eighteen Point Title', rPr: { sz: '36' } }),
        loc('body-run', { paraIndex: 1, runIndex: 0, text: 'Twelve point body.', rPr: { sz: '24' } }),
      ],
      expect: {
        ...L1_NO_CSS,
        sourceSizeHalfPoints: '36',
        effectiveSizePt: 18,
        relativeRatio: 1.5,
        cssFontSize: '1.5rem',
        semanticType: 'Header',
        headingLevel: 1,
      },
      selector: { sourceObjectId: 'title-run' },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-04',
      file: 'nested-same-size-heading.docx',
      variable: 'body 12pt, heading 18pt, inner heading run still 18pt; container-em',
      layer: 'L3',
      profile: 'container-em',
      baseSizePt: 12,
      tolerance: { ratio: 0.0001 },
      document: documentXml({
        paragraphs: [
          { pStyle: 'Normal', runs: [{ text: 'Body twelve.', rPr: { sz: '24' } }] },
          {
            pStyle: 'Heading1',
            runs: [
              { text: 'Heading eighteen ', rPr: { sz: '36' } },
              { text: 'inner-still-eighteen', rPr: { sz: '36' } },
            ],
          },
        ],
      }),
      styles: baseStyles({ heading1Rpr: { b: true, sz: '36' } }),
      objects: [
        loc('body-run', { paraIndex: 0, runIndex: 0, text: 'Body twelve.', rPr: { sz: '24' } }),
        loc('heading-run', { paraIndex: 1, runIndex: 0, text: 'Heading eighteen ', rPr: { sz: '36' } }),
        loc('inner-same', { paraIndex: 1, runIndex: 1, text: 'inner-still-eighteen', rPr: { sz: '36' } }),
      ],
      expect: { ...L1_NO_CSS, profile: 'container-em', finalMustNotBe2_25: true },
      expectByObjectId: {
        'body-run': { effectiveSizePt: 12, relativeRatio: 1, cssFontSize: '1em' },
        'heading-run': { effectiveSizePt: 18, relativeRatioToBody: 1.5, cssFontSize: '1.5em', semanticType: 'Header' },
        'inner-same': {
          effectiveSizePt: 18,
          relativeRatioToParentHeading: 1,
          cssFontSize: '1em',
          relativeRatioToBody: 1.5,
          mustNotBe: 2.25,
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-05',
      file: 'heading-inner-smaller.docx',
      variable: '18pt heading with inner 12pt fragment; container-em → 2/3em',
      layer: 'L3',
      profile: 'container-em',
      baseSizePt: 12,
      tolerance: { ratio: 0.0001 },
      document: documentXml({
        paragraphs: [
          { pStyle: 'Normal', runs: [{ text: 'Body twelve.', rPr: { sz: '24' } }] },
          {
            pStyle: 'Heading1',
            runs: [
              { text: 'Heading ', rPr: { sz: '36' } },
              { text: 'inner-twelve', rPr: { sz: '24' } },
            ],
          },
        ],
      }),
      styles: baseStyles({ heading1Rpr: { b: true, sz: '36' } }),
      objects: [
        loc('heading-run', { paraIndex: 1, runIndex: 0, text: 'Heading ', rPr: { sz: '36' } }),
        loc('inner-small', { paraIndex: 1, runIndex: 1, text: 'inner-twelve', rPr: { sz: '24' } }),
      ],
      expect: { ...L1_NO_CSS },
      expectByObjectId: {
        'heading-run': { effectiveSizePt: 18, cssFontSize: '1.5em' },
        'inner-small': {
          sourceSizeHalfPoints: '24',
          effectiveSizePt: 12,
          relativeRatioToParentHeading: 2 / 3,
          cssFontSize: '0.666667em',
          cssFontSizeFraction: '2/3em',
          relativeRatioToBody: 1,
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-06',
      file: 'root-px-four-stops.docx',
      variable: '18pt (1.5) and 10.5pt (0.875) runs for html root 12/16/20/24px numerical model',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      tolerance: { ratio: 0.0001 },
      document: documentXml({
        paragraphs: [
          { pStyle: 'Heading1', runs: [{ text: 'RatioOnePointFive', rPr: { sz: '36' } }] },
          { pStyle: 'Normal', runs: [{ text: 'RatioZeroEightSevenFive', rPr: { sz: '21' } }] },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('r15', { paraIndex: 0, runIndex: 0, text: 'RatioOnePointFive', rPr: { sz: '36' } }),
        loc('r0875', { paraIndex: 1, runIndex: 0, text: 'RatioZeroEightSevenFive', rPr: { sz: '21' } }),
      ],
      expect: {
        ...L1_NO_CSS,
        reportMustNotClaimBrowserRendering: true,
        numericalModelName: '字号规则与继承数值验证',
        htmlRootPx: [12, 16, 20, 24],
        model: {
          '1.5rem': { px: [18, 24, 30, 36] },
          '0.875rem': { px: [10.5, 14, 17.5, 21] },
        },
      },
      expectByObjectId: {
        r15: { sourceSizeHalfPoints: '36', effectiveSizePt: 18, relativeRatio: 1.5, cssFontSize: '1.5rem' },
        r0875: { sourceSizeHalfPoints: '21', effectiveSizePt: 10.5, relativeRatio: 0.875, cssFontSize: '0.875rem' },
      },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-07',
      file: 'rem-not-tied-to-body.docx',
      variable: 'body 14pt, heading 18pt; root-rem uses 12pt html root not body',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      tolerance: { ratio: 0.0001 },
      document: documentXml({
        paragraphs: [
          { pStyle: 'Normal', runs: [{ text: 'BodyFourteenPoint', rPr: { sz: '28' } }] },
          { pStyle: 'Heading1', runs: [{ text: 'HeadingEighteen', rPr: { sz: '36' } }] },
        ],
      }),
      styles: baseStyles({ docDefaults: { sz: '28' }, heading1Rpr: { b: true, sz: '36' } }),
      objects: [
        loc('body-14', { paraIndex: 0, runIndex: 0, text: 'BodyFourteenPoint', rPr: { sz: '28' } }),
        loc('title-run', { paraIndex: 1, runIndex: 0, text: 'HeadingEighteen', rPr: { sz: '36' } }),
      ],
      expect: {
        ...L1_NO_CSS,
        scaleEntry: 'html',
        remDoesNotFollowBody: true,
        wrongBodyRelativeWouldBe: cssRem(18, 14),
        correctCssFontSize: '1.5rem',
        model: {
          htmlRootPx: [12, 16, 20, 24],
          titlePxFromRem: [18, 24, 30, 36],
          bodyCssChangedToPx: 20,
          titlePxStill: [18, 24, 30, 36],
        },
      },
      expectByObjectId: {
        'body-14': { effectiveSizePt: 14, relativeRatio: ratio(14, 12), cssFontSize: cssRem(14, 12) },
        'title-run': { effectiveSizePt: 18, relativeRatio: 1.5, cssFontSize: '1.5rem', semanticType: 'Header' },
      },
    }),
  );

  const coverRpr = { sz: '96' };
  const heading18 = { sz: '36' };
  const body12 = { sz: '24' };
  const bodyText = 'Body twelve point candidate text that should dominate auto base by character count. ';
  out.push(
    fx({
      id: 'SIZE-08',
      file: 'cover-48-body-12-heading-18.docx',
      variable: 'cover 48pt + heading 18pt + long 12pt body; auto base must pick 12pt',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      document: documentXml({
        paragraphs: [
          { pStyle: 'Heading1', runs: [{ text: 'COVER FORTY EIGHT', rPr: coverRpr }] },
          { pStyle: 'Heading2', runs: [{ text: 'Heading Eighteen', rPr: heading18 }] },
          { pStyle: 'Normal', runs: [{ text: bodyText + bodyText + bodyText + bodyText, rPr: body12 }] },
        ],
      }),
      styles: baseStyles({ heading1Rpr: { b: true, sz: '96' }, heading2Rpr: { b: true, sz: '36' } }),
      objects: [
        loc('cover-run', { paraIndex: 0, runIndex: 0, text: 'COVER FORTY EIGHT', rPr: coverRpr }),
        loc('heading-run', { paraIndex: 1, runIndex: 0, text: 'Heading Eighteen', rPr: heading18 }),
        loc('body-run', { paraIndex: 2, runIndex: 0, text: bodyText + bodyText + bodyText + bodyText, rPr: body12 }),
      ],
      expect: {
        ...L1_NO_CSS,
        autoBasePt: 12,
        autoBaseHalfPoints: '24',
        coverMustNotWin: true,
        headingMustNotWin: true,
        candidatesByHalfPoints: {
          96: Array.from('COVER FORTY EIGHT').length,
          36: Array.from('Heading Eighteen').length,
          24: Array.from(bodyText + bodyText + bodyText + bodyText).length,
        },
        statisticsUseCharactersNotRuns: true,
        confidenceAndCandidateStatsRequired: true,
      },
      expectByObjectId: {
        'cover-run': { effectiveSizePt: 48, relativeRatio: 4, cssFontSize: '4rem' },
        'heading-run': { effectiveSizePt: 18, relativeRatio: 1.5, cssFontSize: '1.5rem' },
        'body-run': { effectiveSizePt: 12, relativeRatio: 1, cssFontSize: '1rem' },
      },
    }),
  );

  function size09(id, file, nRuns, parameterizedOf) {
    const total = 100;
    const chunk = total / nRuns;
    const chars = 'abcdefghij'.repeat(10);
    const runs = [];
    for (let i = 0; i < nRuns; i += 1) {
      const text = chars.slice(i * chunk, (i + 1) * chunk);
      runs.push({ text, rPr: body12 });
    }
    out.push(
      fx({
        id,
        file,
        variable: `100 characters of 12pt body split into ${nRuns} run(s)`,
        layer: 'L3',
        profile: 'root-rem',
        baseSizePt: 12,
        parameterizedOf,
        document: documentXml({ paragraphs: [{ pStyle: 'Normal', runs }] }),
        styles: baseStyles(),
        objects: runs.map((rn, i) => loc(`run-${i}`, { paraIndex: 0, runIndex: i, text: rn.text, rPr: body12 })),
        expect: {
          ...L1_NO_CSS,
          autoBasePt: 12,
          characterCount: 100,
          runCount: nRuns,
          statisticsUseCharactersNotRuns: true,
          effectiveStyleUnchangedAcrossSplits: true,
          ...(id === 'SIZE-09'
            ? { parameterizedAs: ['SIZE-09-1', 'SIZE-09', 'SIZE-09-100'] }
            : {}),
        },
      }),
    );
  }
  size09('SIZE-09-1', 'body-12pt-1-run.docx', 1, 'SIZE-09');
  size09('SIZE-09', 'body-12pt-10-runs.docx', 10, null);
  size09('SIZE-09-100', 'body-12pt-100-runs.docx', 100, 'SIZE-09');

  out.push(
    fx({
      id: 'SIZE-10',
      file: 'math-only-no-body-size.docx',
      variable: 'document is an oMath fraction with no body sz; auto base must fall back',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      document: documentXml({ mathNs: true, extraBody: `<w:p>${oMathFraction()}</w:p>` }),
      styles: stylesXml({
        styles: [{ type: 'paragraph', styleId: 'Normal', name: 'Normal', default: true }],
      }),
      objects: [loc('math-num', { paraIndex: 0, text: '1', part: 'word/document.xml' })],
      expect: {
        ...L1_NO_CSS,
        noDeterminableBodySize: true,
        autoFallbackPt: 12,
        fallbackFromProfile: true,
        warningRequired: true,
        diagnosticCode: 'DOCX_SIZE_BASE_FALLBACK',
        mustNotWriteFallbackIntoSourceAttributes: true,
      },
    }),
  );

  const illegal = [
    { id: 'zero', text: 'SizeZero', rPr: { sz: '0' }, kind: 'illegal', sourceSizeHalfPoints: '0' },
    { id: 'negative', text: 'SizeNegative', rPr: { sz: '-4' }, kind: 'illegal', sourceSizeHalfPoints: '-4' },
    { id: 'nonnumeric', text: 'SizeNonNumeric', rPr: { sz: 'not-a-number' }, kind: 'illegal', sourceSizeHalfPoints: 'not-a-number' },
    { id: 'overbudget', text: 'SizeOverBudget', rPr: { sz: '999999' }, kind: 'illegal', sourceSizeHalfPoints: '999999' },
    { id: 'missing', text: 'SizeMissing', rPr: null, kind: 'missing', sourceSizeHalfPoints: null },
  ];
  out.push(
    fx({
      id: 'SIZE-11',
      file: 'illegal-and-missing-size.docx',
      variable: 'sz 0, negative, non-numeric, over-budget, and missing as distinct cases',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      document: documentXml({
        paragraphs: illegal.map((it) => ({ runs: [{ text: it.text, rPr: it.rPr }] })),
      }),
      styles: stylesXml({
        styles: [{ type: 'paragraph', styleId: 'Normal', name: 'Normal', default: true }],
      }),
      objects: illegal.map((it, i) => loc(`sz-${it.id}`, { paraIndex: i, runIndex: 0, text: it.text, rPr: it.rPr })),
      expect: {
        ...L1_NO_CSS,
        distinguishMissingFromIllegal: true,
        cssMustNotContainNaNOrInfinity: true,
        strictMode: 'fail-on-illegal',
        lenientMode: 'unresolved-with-diagnostic',
      },
      expectByObjectId: Object.fromEntries(
        illegal.map((it) => [
          `sz-${it.id}`,
          {
            text: it.text,
            sourceSizeHalfPoints: it.sourceSizeHalfPoints,
            kind: it.kind,
            cssFontSize: null,
            unresolved: it.kind === 'illegal' || it.kind === 'missing',
          },
        ]),
      ),
    }),
  );

  const size12 = { sz: '24', szCs: '28', rFonts: { ascii: 'Times New Roman', cs: 'Traditional Arabic' }, lang: { bidi: 'ar-SA' } };
  out.push(
    directRun('Hello مرحبا', size12, {
      id: 'SIZE-12',
      file: 'sz-24-szcs-28-mixed.docx',
      variable: 'mixed script run sz=24 (12pt) and szCs=28 (14pt)',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      oid: 'mixed-size-run',
      expect: {
        ...L1_NO_CSS,
        text: 'Hello مرحبا',
        sourceSizeHalfPoints: '24',
        sourceSizeCsHalfPoints: '28',
        latinEffectiveSizePt: 12,
        complexScriptEffectiveSizePt: 14,
        mustNotApplySzCsToWholeRun: true,
        provenance: {
          sz: { layer: 'direct-run', sourceValue: '24' },
          szCs: { layer: 'direct-run', sourceValue: '28' },
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-13',
      file: 'superscript-and-explicit-small.docx',
      variable: 'superscript with same 12pt and with explicit 8pt; no double shrink',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      document: documentXml({
        paragraphs: [
          {
            runs: [
              { text: 'E=mc', rPr: { sz: '24' } },
              { text: '2', rPr: { sz: '24', vertAlign: 'superscript' } },
            ],
          },
          {
            runs: [
              { text: 'n', rPr: { sz: '24' } },
              { text: 'k', rPr: { sz: '16', vertAlign: 'subscript' } },
            ],
          },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('super-same', { paraIndex: 0, runIndex: 1, text: '2', rPr: { sz: '24', vertAlign: 'superscript' } }),
        loc('sub-small', { paraIndex: 1, runIndex: 1, text: 'k', rPr: { sz: '16', vertAlign: 'subscript' } }),
      ],
      expect: {
        ...L1_NO_CSS,
        keepSuperscriptSubscriptNodes: true,
        styleWrapperMustNotDoubleShrink: true,
      },
      expectByObjectId: {
        'super-same': {
          sourceSizeHalfPoints: '24',
          effectiveSizePt: 12,
          relativeRatio: 1,
          vertAlign: 'superscript',
          semanticType: 'Superscript',
        },
        'sub-small': {
          sourceSizeHalfPoints: '16',
          effectiveSizePt: 8,
          relativeRatio: 8 / 12,
          cssFontSize: cssRem(8, 12),
          vertAlign: 'subscript',
          semanticType: 'Subscript',
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-14',
      file: 'table-heading-caption-sizes.docx',
      variable: 'outer body 12pt, table heading 14pt, table caption/note 9pt',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      document: documentXml({
        paragraphs: [
          { pStyle: 'Normal', runs: [{ text: 'OuterBodyTwelve', rPr: { sz: '24' } }] },
          {
            table: {
              cols: ['3000', '3000'],
              tblLook: { firstRow: 1, noHBand: 1, noVBand: 1 },
              rows: [
                [
                  { text: 'TableHead', rPr: { sz: '28' } },
                  { text: 'ColB', rPr: { sz: '28' } },
                ],
                [
                  { text: 'TableNoteNine', rPr: { sz: '18' } },
                  { text: 'CellTwelve', rPr: { sz: '24' } },
                ],
              ],
            },
          },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('outer', { paraIndex: 0, text: 'OuterBodyTwelve', rPr: { sz: '24' } }),
        loc('table-head', { text: 'TableHead', rPr: { sz: '28' }, table: 0, cell: { row: 0, col: 0 } }),
        loc('table-note', { text: 'TableNoteNine', rPr: { sz: '18' }, table: 0, cell: { row: 1, col: 0 } }),
      ],
      expect: { ...L1_NO_CSS, coordinateProjectBaseCssWithGeneratedSizes: true },
      expectByObjectId: {
        outer: { effectiveSizePt: 12, cssFontSize: '1rem' },
        'table-head': { effectiveSizePt: 14, relativeRatio: 14 / 12, cssFontSize: cssRem(14, 12) },
        'table-note': { effectiveSizePt: 9, relativeRatio: 9 / 12, cssFontSize: cssRem(9, 12) },
      },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-15',
      file: 'size-modes-relative-absolute-off.docx',
      variable: 'same 18pt heading / 12pt body run under relative, absolute, off',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      document: documentXml({
        paragraphs: [
          { pStyle: 'Heading1', runs: [{ text: 'ModeTitleEighteen', rPr: { sz: '36' } }] },
          { pStyle: 'Normal', runs: [{ text: 'ModeBodyTwelve', rPr: { sz: '24' } }] },
        ],
      }),
      styles: baseStyles({ heading1Rpr: { b: true, sz: '36' } }),
      objects: [loc('title-run', { paraIndex: 0, runIndex: 0, text: 'ModeTitleEighteen', rPr: { sz: '36' } })],
      expect: {
        ...L1_NO_CSS,
        sourceSizeHalfPoints: '36',
        effectiveSizePt: 18,
        modes: {
          relative: {
            cssFontSize: '1.5rem',
            forbiddenPatterns: ['font-size:\\s*\\d+(\\.\\d+)?pt', 'font-size:\\s*\\d+(\\.\\d+)?px'],
          },
          absolute: { cssFontSize: '18pt', identifiedAs: 'absolute' },
          off: { cssFontSize: null, noSizeOverride: true },
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'SIZE-16',
      file: 'plugin-idempotent.docx',
      variable: '18pt heading sample for a second plugin pass; no double multiply',
      layer: 'L3',
      profile: 'root-rem',
      baseSizePt: 12,
      document: documentXml({
        paragraphs: [
          { pStyle: 'Heading1', runs: [{ text: 'IdempotentTitle', rPr: { sz: '36' } }] },
          { pStyle: 'Normal', runs: [{ text: 'IdempotentBody', rPr: { sz: '24' } }] },
        ],
      }),
      styles: baseStyles({ heading1Rpr: { b: true, sz: '36' } }),
      objects: [loc('title-run', { paraIndex: 0, runIndex: 0, text: 'IdempotentTitle', rPr: { sz: '36' } })],
      expect: {
        ...L1_NO_CSS,
        sourceSizeHalfPoints: '36',
        effectiveSizePt: 18,
        relativeRatio: 1.5,
        cssFontSize: '1.5rem',
        secondPass: {
          noDuplicateSpans: true,
          noRepeatedSizeMultiply: true,
          cssHashStable: true,
        },
      },
    }),
  );

  // --- COLOR ---
  const colorRuns = [
    { oid: 'red-upper', text: 'RedUpper', rPr: { color: { val: 'FF0000' }, sz: '24' } },
    { oid: 'green-upper', text: 'GreenUpper', rPr: { color: { val: '00FF00' }, sz: '24' } },
    { oid: 'blue-upper', text: 'BlueUpper', rPr: { color: { val: '0000FF' }, sz: '24' } },
    { oid: 'red-lower', text: 'RedLower', rPr: { color: { val: 'ff0000' }, sz: '24' } },
  ];
  out.push(
    fx({
      id: 'COLOR-01',
      file: 'direct-rgb-case-variants.docx',
      variable: 'direct RGB FF0000/00FF00/0000FF and lowercase ff0000',
      layer: 'L2-L3',
      document: documentXml({ paragraphs: colorRuns.map((c) => ({ runs: [{ text: c.text, rPr: c.rPr }] })) }),
      styles: baseStyles(),
      objects: colorRuns.map((c, i) => loc(c.oid, { paraIndex: i, runIndex: 0, text: c.text, rPr: c.rPr })),
      expect: { ...L1_NO_CSS, sourceModeMustNotRecolor: true },
      expectByObjectId: {
        'red-upper': { sourceColorVal: 'FF0000', effectiveColorRgb: 'FF0000' },
        'green-upper': { sourceColorVal: '00FF00', effectiveColorRgb: '00FF00' },
        'blue-upper': { sourceColorVal: '0000FF', effectiveColorRgb: '0000FF' },
        'red-lower': { sourceColorVal: 'ff0000', effectiveColorRgb: 'FF0000', sourcePreservesCase: true },
      },
    }),
  );

  out.push(
    fx({
      id: 'COLOR-02',
      file: 'color-cascade-layers.docx',
      variable: 'docDefaults green, para red, char blue, direct black — one property at a time',
      layer: 'L2-L3',
      document: documentXml({
        paragraphs: [
          { pStyle: 'Normal', runs: [{ text: 'FromDefaults' }] },
          { pStyle: 'ParaRed', runs: [{ text: 'FromParaRed' }] },
          { pStyle: 'ParaRed', runs: [{ text: 'FromCharBlue', rPr: { rStyle: 'CharBlue' } }] },
          { pStyle: 'ParaRed', runs: [{ text: 'FromDirectBlack', rPr: { rStyle: 'CharBlue', color: { val: '000000' } } }] },
        ],
      }),
      styles: stylesXml({
        docDefaults: { sz: '24', color: { val: '00AA00' } },
        styles: [
          { type: 'paragraph', styleId: 'Normal', name: 'Normal', default: true },
          { type: 'paragraph', styleId: 'ParaRed', name: 'Para Red', basedOn: 'Normal', rPr: { color: { val: 'FF0000' } } },
          { type: 'character', styleId: 'CharBlue', name: 'Char Blue', rPr: { color: { val: '0000FF' } } },
        ],
      }),
      objects: [
        loc('from-defaults', { paraIndex: 0, text: 'FromDefaults', rPr: null }),
        loc('from-para', { paraIndex: 1, text: 'FromParaRed', rPr: null }),
        loc('from-char', { paraIndex: 2, text: 'FromCharBlue', rPr: { rStyle: 'CharBlue' } }),
        loc('from-direct', { paraIndex: 3, text: 'FromDirectBlack', rPr: { rStyle: 'CharBlue', color: { val: '000000' } } }),
      ],
      expect: { ...L1_NO_CSS },
      expectByObjectId: {
        'from-defaults': { effectiveColorRgb: '00AA00', provenance: { color: { layer: 'docDefaults' } } },
        'from-para': { effectiveColorRgb: 'FF0000', provenance: { color: { layer: 'paragraph-style', styleId: 'ParaRed' } } },
        'from-char': { effectiveColorRgb: '0000FF', provenance: { color: { layer: 'character-style', styleId: 'CharBlue' } } },
        'from-direct': { effectiveColorRgb: '000000', provenance: { color: { layer: 'direct-run' } } },
      },
    }),
  );

  const themeAndVal = { color: { val: 'FF0000', themeColor: 'accent1' }, sz: '24' };
  out.push(
    fx({
      id: 'COLOR-03',
      file: 'themecolor-and-val.docx',
      variable: 'themeColor accent1 with cached val FF0000; theme accent1 srgb 4F81BD',
      layer: 'L2-L3',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'ThemeWinsValCached', rPr: themeAndVal }] }] }),
      styles: baseStyles(),
      theme: themeXml({ accent1: '4F81BD' }),
      objects: [loc('theme-val-run', { paraIndex: 0, runIndex: 0, text: 'ThemeWinsValCached', rPr: themeAndVal })],
      expect: {
        ...L1_NO_CSS,
        text: 'ThemeWinsValCached',
        sourceColorVal: 'FF0000',
        sourceThemeColor: 'accent1',
        sourceThemeRgb: '4F81BD',
        effectiveColorRgb: '4F81BD',
        isoIgnoresValWhenThemeColorPresent: true,
        keepBothSourceFields: true,
        mustNotReadOnlyVal: true,
      },
    }),
  );

  const tintRpr = { color: { val: '95B3D7', themeColor: 'accent2', themeTint: '99' }, sz: '24' };
  out.push(
    fx({
      id: 'COLOR-04',
      file: 'theme-tint-4F81BD-99.docx',
      variable: 'accent2 srgb 4F81BD + themeTint 99 → cited golden 95B3D7',
      layer: 'L2-L3',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'TintGolden', rPr: tintRpr }] }] }),
      styles: baseStyles(),
      theme: themeXml({ accent2: '4F81BD' }),
      objects: [loc('tint-run', { paraIndex: 0, runIndex: 0, text: 'TintGolden', rPr: tintRpr })],
      expect: {
        ...L1_NO_CSS,
        text: 'TintGolden',
        sourceColorVal: '95B3D7',
        sourceThemeColor: 'accent2',
        sourceThemeTint: '99',
        sourceThemeRgb: '4F81BD',
        effectiveColorRgb: '95B3D7',
        citation: '[MS-OI29500] 2.1.72.c / ISO background example',
        expectedNotFromProductionAlgorithm: true,
      },
    }),
  );

  const shadeRpr = { color: { val: '943634', themeColor: 'accent2', themeShade: 'BF' }, sz: '24' };
  out.push(
    fx({
      id: 'COLOR-05',
      file: 'theme-shade-C0504D-BF.docx',
      variable: 'accent2 srgb C0504D + themeShade BF → cited golden 943634',
      layer: 'L2-L3',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'ShadeGolden', rPr: shadeRpr }] }] }),
      styles: baseStyles(),
      theme: themeXml({ accent2: 'C0504D' }),
      objects: [loc('shade-run', { paraIndex: 0, runIndex: 0, text: 'ShadeGolden', rPr: shadeRpr })],
      expect: {
        ...L1_NO_CSS,
        text: 'ShadeGolden',
        sourceColorVal: '943634',
        sourceThemeColor: 'accent2',
        sourceThemeShade: 'BF',
        sourceThemeRgb: 'C0504D',
        effectiveColorRgb: '943634',
        citation: '[MS-OI29500] 2.1.72.a',
        expectedNotFromProductionAlgorithm: true,
      },
    }),
  );

  const sysRpr = { color: { themeColor: 'dark1' }, sz: '24' };
  out.push(
    fx({
      id: 'COLOR-06',
      file: 'sysclr-lastclr-dark1.docx',
      variable: 'theme dk1 is sysClr windowText lastClr=000000; run themeColor=dark1',
      layer: 'L2-L3',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'SystemDark1', rPr: sysRpr }] }] }),
      styles: baseStyles(),
      theme: themeXml({ dk1: { sysClr: 'windowText', lastClr: '000000' } }),
      settings: settingsXml({ clrMap: true }),
      objects: [loc('sys-run', { paraIndex: 0, runIndex: 0, text: 'SystemDark1', rPr: sysRpr })],
      expect: {
        ...L1_NO_CSS,
        text: 'SystemDark1',
        sourceThemeColor: 'dark1',
        themeSlot: 'dk1',
        sysClr: 'windowText',
        lastClr: '000000',
        mapping: { t1: 'dark1' },
        effectiveColorRgbViaLastClr: '000000',
        liveSystemColorNotRequired: true,
        mustNotPickWrongSchemeSlot: true,
      },
    }),
  );

  const missingThemeWithVal = { color: { val: '336699', themeColor: 'accent1' }, sz: '24' };
  const missingThemeNoVal = { color: { themeColor: 'accent1' }, sz: '24' };
  out.push(
    fx({
      id: 'COLOR-07',
      file: 'theme-missing-with-and-without-val.docx',
      variable: 'themeColor present, theme part absent; one run has val, one does not',
      layer: 'L2-L3',
      document: documentXml({
        paragraphs: [
          { runs: [{ text: 'HasCachedVal', rPr: missingThemeWithVal }] },
          { runs: [{ text: 'NoCachedVal', rPr: missingThemeNoVal }] },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('with-val', { paraIndex: 0, runIndex: 0, text: 'HasCachedVal', rPr: missingThemeWithVal }),
        loc('without-val', { paraIndex: 1, runIndex: 0, text: 'NoCachedVal', rPr: missingThemeNoVal }),
      ],
      expect: {
        ...L1_NO_CSS,
        mustNotSilentlyBecomeBlack: true,
        diagnosticCode: 'DOCX_THEME_UNRESOLVED',
      },
      expectByObjectId: {
        'with-val': {
          sourceThemeColor: 'accent1',
          sourceColorVal: '336699',
          fallbackPolicy: 'used-explicit-fallback',
          effectiveColorRgb: '336699',
        },
        'without-val': {
          sourceThemeColor: 'accent1',
          sourceColorVal: null,
          effectiveColorRgb: null,
          unresolved: true,
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'COLOR-08',
      file: 'auto-overrides-parent-red.docx',
      variable: 'paragraph style red; run explicit color auto',
      layer: 'L2-L3',
      document: documentXml({
        paragraphs: [{ pStyle: 'ParaRed', runs: [{ text: 'ExplicitAuto', rPr: { color: { val: 'auto' } } }] }],
      }),
      styles: baseStyles({
        extra: [{ type: 'paragraph', styleId: 'ParaRed', name: 'Para Red', basedOn: 'Normal', rPr: { color: { val: 'FF0000' } } }],
      }),
      objects: [loc('auto-run', { paraIndex: 0, runIndex: 0, text: 'ExplicitAuto', rPr: { color: { val: 'auto' } } })],
      expect: {
        ...L1_NO_CSS,
        text: 'ExplicitAuto',
        sourceColorVal: 'auto',
        autoIsNotMissing: true,
        mustNotInheritParentRed: true,
        effectiveColor: 'color(auto)',
        readerModeUsesReaderForegroundPolicy: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'COLOR-09',
      file: 'undeclared-color-inherits.docx',
      variable: 'run declares no color; docDefaults 336699 so black/auto must not be invented',
      layer: 'L2-L3',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'NoDirectColor', rPr: { sz: '24' } }] }] }),
      styles: stylesXml({
        docDefaults: { sz: '24', color: { val: '336699' } },
        styles: [{ type: 'paragraph', styleId: 'Normal', name: 'Normal', default: true }],
      }),
      objects: [loc('inherit-run', { paraIndex: 0, runIndex: 0, text: 'NoDirectColor', rPr: { sz: '24' } })],
      expect: {
        ...L1_NO_CSS,
        text: 'NoDirectColor',
        sourceColorVal: null,
        mustNotInventAuto: true,
        mustNotInventBlack: true,
        effectiveColorRgb: '336699',
        provenance: { color: { layer: 'docDefaults', sourceValue: '336699' } },
      },
    }),
  );

  out.push(
    fx({
      id: 'COLOR-10',
      file: 'highlight-none-vs-missing.docx',
      variable: 'parent yellow highlight; child none vs child missing',
      layer: 'L2-L3',
      document: documentXml({
        paragraphs: [
          { pStyle: 'ParaYellow', runs: [{ text: 'NoneClears', rPr: { highlight: 'none' } }] },
          { pStyle: 'ParaYellow', runs: [{ text: 'MissingInherits' }] },
        ],
      }),
      styles: baseStyles({
        extra: [{ type: 'paragraph', styleId: 'ParaYellow', name: 'Para Yellow', basedOn: 'Normal', rPr: { highlight: 'yellow' } }],
      }),
      objects: [
        loc('hl-none', { paraIndex: 0, text: 'NoneClears', rPr: { highlight: 'none' } }),
        loc('hl-missing', { paraIndex: 1, text: 'MissingInherits', rPr: null }),
      ],
      expect: { ...L1_NO_CSS, noneIsNotMissing: true },
      expectByObjectId: {
        'hl-none': { sourceHighlight: 'none', effectiveHighlight: 'none', highlightCleared: true },
        'hl-missing': { sourceHighlight: null, effectiveHighlight: 'yellow', effectiveHighlightRgb: 'FFFF00' },
      },
    }),
  );

  const shdFill = { shd: { val: 'clear', fill: 'FFFF99' }, sz: '24' };
  const shdTheme = { shd: { val: 'clear', fill: 'FFFFFF', themeFill: 'accent2' }, sz: '24' };
  const shdClear = { shd: { val: 'nil', fill: 'auto' }, sz: '24' };
  out.push(
    fx({
      id: 'COLOR-11',
      file: 'run-shading-fill-theme-clear.docx',
      variable: 'solid fill, themeFill, and explicit nil/auto clear',
      layer: 'L2-L3',
      document: documentXml({
        paragraphs: [
          { pStyle: 'ParaShaded', runs: [{ text: 'SolidFill', rPr: shdFill }] },
          { pStyle: 'ParaShaded', runs: [{ text: 'ThemeFill', rPr: shdTheme }] },
          { pStyle: 'ParaShaded', runs: [{ text: 'ExplicitClear', rPr: shdClear }] },
        ],
      }),
      styles: baseStyles({
        extra: [
          {
            type: 'paragraph',
            styleId: 'ParaShaded',
            name: 'Para Shaded',
            basedOn: 'Normal',
            rPr: { shd: { val: 'clear', fill: 'CCCCCC' } },
          },
        ],
      }),
      theme: themeXml({ accent2: '4F81BD' }),
      objects: [
        loc('solid-fill', { paraIndex: 0, text: 'SolidFill', rPr: shdFill }),
        loc('theme-fill', { paraIndex: 1, text: 'ThemeFill', rPr: shdTheme }),
        loc('explicit-clear', { paraIndex: 2, text: 'ExplicitClear', rPr: shdClear }),
      ],
      expect: { ...L1_NO_CSS, solidFillSupported: true, explicitClearMustNotReinherit: true },
      expectByObjectId: {
        'solid-fill': { sourceShdFill: 'FFFF99', sourceShdVal: 'clear', effectiveFillRgb: 'FFFF99' },
        'theme-fill': { sourceThemeFill: 'accent2', sourceShdFill: 'FFFFFF', themeFillSupersedesFill: true, sourceThemeRgb: '4F81BD' },
        'explicit-clear': { sourceShdVal: 'nil', sourceShdFill: 'auto', mustNotReinheritParaCCCCCC: true },
      },
    }),
  );

  const hlAndShd = { highlight: 'yellow', shd: { val: 'clear', fill: '00FFFF' }, sz: '24' };
  out.push(
    fx({
      id: 'COLOR-12',
      file: 'highlight-and-shading.docx',
      variable: 'same run has highlight yellow and shd fill 00FFFF; highlight wins display',
      layer: 'L2-L3',
      document: documentXml({ paragraphs: [{ runs: [{ text: 'BothBackgrounds', rPr: hlAndShd }] }] }),
      styles: baseStyles(),
      objects: [loc('both-bg', { paraIndex: 0, runIndex: 0, text: 'BothBackgrounds', rPr: hlAndShd })],
      expect: {
        ...L1_NO_CSS,
        text: 'BothBackgrounds',
        sourceHighlight: 'yellow',
        sourceShdFill: '00FFFF',
        keepBothSourceFields: true,
        displayBackgroundFollowsHighlight: true,
        effectiveHighlightRgb: 'FFFF00',
        mustNotKeepOnlyUnsourcedBackground: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'COLOR-13',
      file: 'source-reader-color-with-image.docx',
      variable: 'direct red text plus 1x1 image; source vs reader color modes',
      layer: 'L3',
      document: documentXml({
        extraBody: `${paraXml({ runs: [{ text: 'SourceRed', rPr: { color: { val: 'FF0000' }, sz: '24' } }] })}${paraXml({ runs: [] }).replace('</w:p>', `${drawingPixel('rIdImg')}</w:p>`)}`,
      }),
      styles: baseStyles(),
      image: PNG_1x1_RED,
      imageRid: 'rIdImg',
      objects: [
        loc('red-run', { paraIndex: 0, runIndex: 0, text: 'SourceRed', rPr: { color: { val: 'FF0000' }, sz: '24' } }),
        loc('pixel', { paraIndex: 1, part: 'word/media/pixel.png' }),
      ],
      expect: {
        ...L1_NO_CSS,
        sourceColorVal: 'FF0000',
        modes: {
          source: { sourceDataUnchanged: true, cssMayUseSourceRgb: true },
          reader: { sourceDataUnchanged: true, usesReaderColorPolicy: true },
        },
        imageMustNotBeInvertedOrFiltered: true,
      },
    }),
  );

  const evilColor = { color: { val: 'FF0000;background:url(javascript:alert(1))' }, sz: '24' };
  const badHex = { color: { val: 'GGHHII' }, sz: '24' };
  const patternShd = { shd: { val: 'horzStripe', fill: 'FFFF00', color: 'FF0000' }, sz: '24' };
  out.push(
    fx({
      id: 'COLOR-14',
      file: 'illegal-color-and-pattern-shd.docx',
      variable: 'CSS injection in color val, illegal hex, patterned shading',
      layer: 'L2-L3',
      document: documentXml({
        paragraphs: [
          { runs: [{ text: 'InjectColor', rPr: evilColor }] },
          { runs: [{ text: 'BadHex', rPr: badHex }] },
          { runs: [{ text: 'PatternShd', rPr: patternShd }] },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('inject', { paraIndex: 0, text: 'InjectColor', rPr: evilColor }),
        loc('badhex', { paraIndex: 1, text: 'BadHex', rPr: badHex }),
        loc('pattern', { paraIndex: 2, text: 'PatternShd', rPr: patternShd }),
      ],
      expect: {
        ...L1_NO_CSS,
        mustNotInjectCss: true,
        cssMustNotContain: ['url(', 'javascript:', 'expression(', 'background:'],
        strictModeDoesNotCountAsSuccess: true,
      },
      expectByObjectId: {
        inject: { sourceColorVal: 'FF0000;background:url(javascript:alert(1))', unresolved: true, unsupported: 'illegal-color' },
        badhex: { sourceColorVal: 'GGHHII', unresolved: true, unsupported: 'illegal-hex' },
        pattern: { sourceShdVal: 'horzStripe', sourceShdFill: 'FFFF00', unsupported: 'pattern-shading', unresolved: true },
      },
    }),
  );

  // --- REG ---
  const h1 = { rFonts: { ascii: 'Cambria', hAnsi: 'Cambria' }, sz: '36', b: true };
  const h2 = { rFonts: { ascii: 'Cambria', hAnsi: 'Cambria' }, sz: '32', b: true };
  const bodyF = { rFonts: { ascii: 'Times New Roman', hAnsi: 'Times New Roman' }, sz: '24' };
  const customF = { rFonts: { ascii: 'Georgia', hAnsi: 'Georgia' }, sz: '24', i: true };
  out.push(
    fx({
      id: 'REG-01',
      file: 'heading1-heading2-body-custom.docx',
      variable: 'Heading1/2, Normal body, custom paragraph style, each with source fonts',
      layer: 'L4',
      document: documentXml({
        paragraphs: [
          { pStyle: 'Heading1', runs: [{ text: 'Heading One Title', rPr: h1 }] },
          { pStyle: 'Normal', runs: [{ text: 'First body paragraph.', rPr: bodyF }] },
          { pStyle: 'Heading2', runs: [{ text: 'Heading Two Title', rPr: h2 }] },
          { pStyle: 'Normal', runs: [{ text: 'Second body paragraph.', rPr: bodyF }] },
          { pStyle: 'MyQuote', runs: [{ text: 'Custom quote paragraph.', rPr: customF }] },
        ],
      }),
      styles: baseStyles({
        heading1Rpr: h1,
        heading2Rpr: h2,
        extra: [{ type: 'paragraph', styleId: 'MyQuote', name: 'My Quote', custom: true, basedOn: 'Normal', rPr: customF }],
      }),
      objects: [
        loc('h1', { paraIndex: 0, text: 'Heading One Title', rPr: h1 }),
        loc('body1', { paraIndex: 1, text: 'First body paragraph.', rPr: bodyF }),
        loc('h2', { paraIndex: 2, text: 'Heading Two Title', rPr: h2 }),
        loc('body2', { paraIndex: 3, text: 'Second body paragraph.', rPr: bodyF }),
        loc('custom', { paraIndex: 4, text: 'Custom quote paragraph.', rPr: customF }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: [
          'Heading One Title',
          'First body paragraph.',
          'Heading Two Title',
          'Second body paragraph.',
          'Custom quote paragraph.',
        ],
        mustNotDegradeHeadingsToPlainDiv: true,
        headingLevelsMatchUpstream: true,
      },
      expectByObjectId: {
        h1: { semanticType: 'Header', headingLevel: 1, sourceFontAscii: 'Cambria', sourceSizeHalfPoints: '36' },
        h2: { semanticType: 'Header', headingLevel: 2, sourceFontAscii: 'Cambria', sourceSizeHalfPoints: '32' },
        body1: { semanticType: 'Para', sourceFontAscii: 'Times New Roman', sourceSizeHalfPoints: '24' },
        body2: { semanticType: 'Para', sourceFontAscii: 'Times New Roman', sourceSizeHalfPoints: '24' },
        custom: { customStyleName: 'My Quote', sourceFontAscii: 'Georgia', sourceSizeHalfPoints: '24' },
      },
    }),
  );

  const missingFace = { rFonts: { ascii: 'DoesNotExistFont-xpandoc-missing', hAnsi: 'DoesNotExistFont-xpandoc-missing' }, sz: '24' };
  out.push(
    directRun('MissingFileFont', missingFace, {
      id: 'FONT-10',
      file: 'missing-font-file.docx',
      variable: 'declared typeface with no font file in the package or on disk',
      layer: 'L3',
      oid: 'missing-file-run',
      expect: {
        ...L1_NO_CSS,
        text: 'MissingFileFont',
        sourceFontAscii: 'DoesNotExistFont-xpandoc-missing',
        diagnosticsCode: 'FONT_FILE_UNVERIFIED',
        cssMustNotContain: ['@font-face', 'url('],
        renderingNotVerified: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'FONT-11',
      file: 'embedded-font-not-distributed.docx',
      variable: 'DOCX contains an embedded font part; default policy does not copy it',
      layer: 'L3',
      document: documentXml({
        paragraphs: [{ runs: [{ text: 'EmbeddedFaceBody', rPr: { rFonts: { ascii: 'EmbeddedDemo', hAnsi: 'EmbeddedDemo' }, sz: '24' } }] }],
      }),
      styles: baseStyles(),
      extraParts: { 'word/fonts/demo.odttf': Buffer.alloc(64, 7) },
      extraDefaults: [['odttf', CT.font]],
      extraDocRels: [{ id: 'rIdFont1', type: REL.font, target: 'fonts/demo.odttf' }],
      objects: [loc('embed-run', { paraIndex: 0, text: 'EmbeddedFaceBody', rPr: { rFonts: { ascii: 'EmbeddedDemo' }, sz: '24' } })],
      expect: {
        ...L1_NO_CSS,
        text: 'EmbeddedFaceBody',
        sourceFontAscii: 'EmbeddedDemo',
        diagnosticsCode: 'FONT_EMBED_SKIPPED',
        cssMustNotContain: ['@font-face', 'url('],
        mustNotCopyFontFile: true,
      },
    }),
  );

  const sameFace = { rFonts: { ascii: 'Times New Roman', hAnsi: 'Times New Roman' }, sz: '24' };
  out.push(
    fx({
      id: 'FONT-12',
      file: 'adjacent-same-font-different-links.docx',
      variable: 'adjacent same-font runs with different hyperlink/bookmark ranges must not merge',
      layer: 'L3',
      rNs: true,
      document: documentXml({
        rNs: true,
        paragraphs: [
          {
            bookmarkStart: { id: '0', name: 'hereTarget' },
            bookmarkEnd: { id: '0' },
            runs: [
              { text: 'AlphaLink', rPr: sameFace, hyperlink: { rid: 'rIdExt1' } },
              { text: 'AlphaLink', rPr: sameFace, hyperlink: { rid: 'rIdExt2' } },
              { text: 'AlphaLink', rPr: sameFace, hyperlink: { anchor: 'hereTarget' } },
            ],
          },
        ],
      }),
      styles: baseStyles(),
      extraDocRels: [
        { id: 'rIdExt1', type: REL.hyperlink, target: 'https://example.com/one', targetMode: 'External' },
        { id: 'rIdExt2', type: REL.hyperlink, target: 'https://example.com/two', targetMode: 'External' },
      ],
      objects: [
        loc('link-one', { paraIndex: 0, runIndex: 0, text: 'AlphaLink', rPr: sameFace }),
        loc('link-two', { paraIndex: 0, runIndex: 1, text: 'AlphaLink', rPr: sameFace }),
        loc('link-internal', { paraIndex: 0, runIndex: 2, text: 'AlphaLink', rPr: sameFace }),
      ],
      expect: {
        ...L1_NO_CSS,
        text: 'AlphaLinkAlphaLinkAlphaLink',
        characterSequenceUnchanged: true,
        sourceFontAscii: 'Times New Roman',
        linkTargets: ['https://example.com/one', 'https://example.com/two', 'hereTarget'],
        mustNotMergeSemanticBoundaries: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-02',
      file: 'complex-numbering.docx',
      variable: 'start 3, continue, restart, nested, and lowerRoman samples',
      layer: 'L4',
      document: documentXml({
        paragraphs: [
          { numPr: { ilvl: '0', numId: '1' }, runs: [{ text: 'StartThree-A', rPr: bodyF }] },
          { numPr: { ilvl: '0', numId: '1' }, runs: [{ text: 'StartThree-B', rPr: bodyF }] },
          { numPr: { ilvl: '1', numId: '1' }, runs: [{ text: 'NestedChild', rPr: bodyF }] },
          { numPr: { ilvl: '0', numId: '2' }, runs: [{ text: 'RestartOne', rPr: bodyF }] },
          { numPr: { ilvl: '0', numId: '3' }, runs: [{ text: 'RomanItem', rPr: bodyF }] },
        ],
      }),
      styles: baseStyles(),
      numbering: numberingXml({
        abstracts: [
          {
            abstractId: 0,
            levels: [
              { ilvl: 0, start: 3, fmt: 'decimal', lvlText: '%1.' },
              { ilvl: 1, start: 1, fmt: 'decimal', lvlText: '%1.%2.' },
            ],
          },
          {
            abstractId: 1,
            levels: [{ ilvl: 0, start: 1, fmt: 'lowerRoman', lvlText: '%1.' }],
          },
        ],
        nums: [
          { numId: 1, abstractId: 0 },
          { numId: 2, abstractId: 0, startOverride: 1 },
          { numId: 3, abstractId: 1 },
        ],
      }),
      objects: [
        loc('n1', { paraIndex: 0, text: 'StartThree-A', rPr: bodyF }),
        loc('n2', { paraIndex: 1, text: 'StartThree-B', rPr: bodyF }),
        loc('nested', { paraIndex: 2, text: 'NestedChild', rPr: bodyF }),
        loc('restart', { paraIndex: 3, text: 'RestartOne', rPr: bodyF }),
        loc('roman', { paraIndex: 4, text: 'RomanItem', rPr: bodyF }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['StartThree-A', 'StartThree-B', 'NestedChild', 'RestartOne', 'RomanItem'],
        astTypesInclude: ['OrderedList'],
        listStart: 3,
        listStartAndLevelUnchanged: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-03',
      file: 'footnotes-endnotes-styled.docx',
      variable: 'body citations; notes contain style, hyperlink, and a fraction',
      layer: 'L4',
      rNs: true,
      document: documentXml({
        rNs: true,
        mathNs: true,
        paragraphs: [{
          runs: [
            { text: 'See note one', rPr: bodyF },
            { footnoteReference: '1' },
            { text: ' and two', rPr: bodyF },
            { footnoteReference: '2' },
            { text: ' plus end.', rPr: bodyF },
            { endnoteReference: '1' },
          ],
        }],
      }),
      styles: baseStyles(),
      footnotes: notesXml('footnote', [
        {
          id: '1',
          pStyle: 'FootnoteText',
          runs: [{ text: 'NoteWithLink', rPr: { ...fnNoteRpr(), hyperlink: undefined }, hyperlink: { rid: 'rIdFnH' } }],
        },
        {
          id: '2',
          pStyle: 'FootnoteText',
          innerXml: `${runXml({ text: 'NoteMath ', rPr: fnNoteRpr() })}${oMathInlineFraction()}`,
        },
      ]),
      endnotes: notesXml('endnote', [
        { id: '1', pStyle: 'EndnoteText', runs: [{ text: 'EndnoteKept', rPr: fnNoteRpr() }] },
      ]),
      extraDocRels: [
        { id: 'rIdFnH', type: REL.hyperlink, target: 'https://example.com/note', targetMode: 'External' },
      ],
      objects: [
        loc('fn1', { part: 'word/footnotes.xml', text: 'NoteWithLink', note: 'footnote' }),
        loc('en1', { part: 'word/endnotes.xml', text: 'EndnoteKept', note: 'endnote' }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['See note one', 'and two', 'plus end.', 'NoteWithLink', 'EndnoteKept'],
        astTypesInclude: ['Note'],
        noteOrderPreserved: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-04',
      file: 'inline-fraction-spaces.docx',
      variable: 'inline OMML fraction with surrounding spaces, punctuation, and a font span',
      layer: 'L4',
      document: documentXml({
        mathNs: true,
        paragraphs: [{
          innerXml: `${runXml({ text: 'Before ', rPr: bodyF })}${oMathInlineFraction()}${runXml({ text: ', after.', rPr: { ...bodyF, rFonts: { ascii: 'Cambria', hAnsi: 'Cambria' } } })}`,
        }],
      }),
      styles: baseStyles(),
      objects: [loc('before', { paraIndex: 0, text: 'Before ', rPr: bodyF })],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['Before', 'after'],
        astTypesInclude: ['Math'],
        mathType: 'InlineMath',
        mathCount: 1,
        surroundingWhitespaceKept: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-05',
      file: 'display-radical-subscript.docx',
      variable: 'display oMathPara with radical and subscript; inner oMath not double-registered',
      layer: 'L4',
      document: documentXml({ mathNs: true, extraBody: `<w:p>${oMathDisplayRadSub()}</w:p>` }),
      styles: baseStyles(),
      objects: [loc('rad', { paraIndex: 0, text: 'x' })],
      expect: {
        ...L1_NO_CSS,
        astTypesInclude: ['Math'],
        mathType: 'DisplayMath',
        mathCount: 1,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-06',
      file: 'matrix-and-integral.docx',
      variable: 'controlled n-ary integral plus 2x2 matrix in one display math',
      layer: 'L4',
      document: documentXml({ mathNs: true, extraBody: `<w:p>${oMathMatrixIntegral()}</w:p>` }),
      styles: baseStyles(),
      objects: [loc('int', { paraIndex: 0, text: 'x' })],
      expect: {
        ...L1_NO_CSS,
        astTypesInclude: ['Math'],
        mathType: 'DisplayMath',
        mathTeXMustMatch: ['a', 'b', 'c', 'd'],
        mustNotOnlyCheckMathTag: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-07',
      file: 'math-surrounded-by-run-style.docx',
      variable: 'inline math with surrounding body font/color/size; do not force CSS onto MathML descendants',
      layer: 'L4',
      document: documentXml({
        mathNs: true,
        paragraphs: [{
          innerXml: `${runXml({ text: 'Wrap ', rPr: { ...bodyF, color: { val: 'FF0000' }, sz: '28' } })}${oMathInlineFraction()}${runXml({ text: ' end', rPr: { ...bodyF, color: { val: 'FF0000' }, sz: '28' } })}`,
        }],
      }),
      styles: baseStyles(),
      objects: [loc('wrap', { paraIndex: 0, text: 'Wrap ', rPr: { sz: '28', color: { val: 'FF0000' } } })],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['Wrap', 'end'],
        astTypesInclude: ['Math'],
        sourceColorVal: 'FF0000',
        sourceSizeHalfPoints: '28',
        mathMustNotInheritForcedBodyCss: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-08',
      file: 'legacy-ole-equation.docx',
      variable: 'OLE equation embedding with no OMML; must not be claimed as OMML success',
      layer: 'L4',
      document: documentXml({
        rNs: true,
        paragraphs: [{ runs: [{ text: 'SeeLegacyEquation', rPr: bodyF }] }],
      }),
      styles: baseStyles(),
      extraParts: { 'word/embeddings/oleObject1.bin': Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(32, 3)]) },
      extraDocRels: [{ id: 'rIdOle', type: REL.oleObject, target: 'embeddings/oleObject1.bin' }],
      extraDefaults: [['bin', 'application/vnd.openxmlformats-officedocument.oleObject']],
      objects: [loc('ole-caption', { paraIndex: 0, text: 'SeeLegacyEquation', rPr: bodyF })],
      expect: {
        ...L1_NO_CSS,
        text: 'SeeLegacyEquation',
        diagnosticsCode: 'OLE_PART_PRESENT',
        mustNotClaimOmmlSuccess: true,
        noOcr: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-09',
      file: 'merged-table-header.docx',
      variable: 'rowspan/colspan header table with nested paragraph',
      layer: 'L4',
      document: documentXml({
        extraBody: `<w:tbl>
<w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>
<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
<w:tr>
<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${paraXml({ pStyle: 'Heading2', runs: [{ text: 'SpanHeader', rPr: h2 }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'H3', rPr: bodyF }] })}</w:tc>
</w:tr>
<w:tr>
<w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>${paraXml({ runs: [{ text: 'VMergeStart', rPr: bodyF }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'MidCell', rPr: bodyF }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'RightCell', rPr: bodyF }] })}</w:tc>
</w:tr>
<w:tr>
<w:tc><w:tcPr><w:vMerge w:val="continue"/></w:tcPr>${paraXml({ runs: [{ text: '' }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'NestedParaA', rPr: bodyF }] })}${paraXml({ runs: [{ text: 'NestedParaB', rPr: bodyF }] })}</w:tc>
<w:tc>${paraXml({ runs: [{ text: 'LastCell', rPr: bodyF }] })}</w:tc>
</w:tr>
</w:tbl>`,
      }),
      styles: baseStyles({ heading2Rpr: h2 }),
      objects: [
        loc('span', { text: 'SpanHeader', table: 0, cell: { row: 0, col: 0, gridSpan: 2 } }),
        loc('vmerge', { text: 'VMergeStart', table: 0, cell: { row: 1, col: 0, vMerge: 'restart' } }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['SpanHeader', 'H3', 'VMergeStart', 'MidCell', 'RightCell', 'NestedParaA', 'NestedParaB', 'LastCell'],
        astTypesInclude: ['Table', 'Header'],
        mustNotDegradeHeadingsToPlainDiv: true,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-10',
      file: 'images-and-captions.docx',
      variable: 'image with before/after captions, alt text, and a repeated embed',
      layer: 'L4',
      document: documentXml({
        rNs: true,
        paragraphs: [
          { pStyle: 'Caption', runs: [{ text: 'CaptionBefore', rPr: bodyF }] },
        ],
        extraBody: `${paraXml({ runs: [] }).replace('</w:p>', `${drawingPixel('rIdImg', { id: 1, name: 'pixel-a' })}</w:p>`)}
${paraXml({ pStyle: 'Caption', runs: [{ text: 'CaptionAfter', rPr: bodyF }] })}
${paraXml({ runs: [] }).replace('</w:p>', `${drawingPixel('rIdImg', { id: 2, name: 'pixel-b' })}</w:p>`)}`,
      }),
      styles: baseStyles({
        extra: [{ type: 'paragraph', styleId: 'Caption', name: 'caption', basedOn: 'Normal', rPr: { sz: '20', i: true } }],
      }),
      image: PNG_1x1_RED,
      imageRid: 'rIdImg',
      objects: [
        loc('cap-before', { paraIndex: 0, text: 'CaptionBefore' }),
        loc('cap-after', { text: 'CaptionAfter' }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['CaptionBefore', 'CaptionAfter'],
        astTypesInclude: ['Image'],
        imageCount: 2,
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-11',
      file: 'hyperlinks-and-bookmarks.docx',
      variable: 'internal and external links, bookmark across a run, same text different targets',
      layer: 'L4',
      document: documentXml({
        rNs: true,
        paragraphs: [
          {
            bookmarkStart: { id: '7', name: 'destBookmark' },
            runs: [{ text: 'BookmarkHere', rPr: bodyF }],
            bookmarkEnd: { id: '7' },
          },
          {
            runs: [
              { text: 'SameText', rPr: sameFace, hyperlink: { rid: 'rIdExtA' } },
              { text: 'SameText', rPr: sameFace, hyperlink: { rid: 'rIdExtB' } },
              { text: 'JumpIn', rPr: sameFace, hyperlink: { anchor: 'destBookmark' } },
            ],
          },
        ],
      }),
      styles: baseStyles(),
      extraDocRels: [
        { id: 'rIdExtA', type: REL.hyperlink, target: 'https://example.com/a', targetMode: 'External' },
        { id: 'rIdExtB', type: REL.hyperlink, target: 'https://example.com/b', targetMode: 'External' },
      ],
      objects: [
        loc('bm', { paraIndex: 0, text: 'BookmarkHere', rPr: bodyF }),
        loc('ext-a', { paraIndex: 1, runIndex: 0, text: 'SameText', rPr: sameFace }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['BookmarkHere', 'SameText', 'SameText', 'JumpIn'],
        linkTargets: ['https://example.com/a', 'https://example.com/b', 'destBookmark'],
        astTypesInclude: ['Link'],
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-12',
      file: 'track-changes-ins-del.docx',
      variable: 'colored insertion and deletion; run accept/reject/all',
      layer: 'L4',
      document: documentXml({
        paragraphs: [{
          innerXml: `${runXml({ text: 'KeepBody', rPr: bodyF })}${runXml({ text: 'InsertedRed', rPr: { ...bodyF, color: { val: 'FF0000' } }, ins: { id: '1' } })}<w:del w:author="tester" w:date="2020-01-01T00:00:00Z" w:id="2">${runXml({ delText: 'DeletedBlue', rPr: { ...bodyF, color: { val: '0000FF' } } })}</w:del>`,
        }],
      }),
      styles: baseStyles(),
      objects: [
        loc('keep', { paraIndex: 0, text: 'KeepBody', rPr: bodyF }),
        loc('ins', { paraIndex: 0, text: 'InsertedRed' }),
        loc('del', { paraIndex: 0, text: 'DeletedBlue' }),
      ],
      expect: {
        ...L1_NO_CSS,
        trackChanges: {
          accept: { textOrder: ['KeepBody', 'InsertedRed'], mustNotInclude: ['DeletedBlue'] },
          reject: { textOrder: ['KeepBody', 'DeletedBlue'], mustNotInclude: ['InsertedRed'] },
          all: { textOrder: ['KeepBody', 'InsertedRed', 'DeletedBlue'] },
        },
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-13',
      file: 'ref-field-and-visible-text.docx',
      variable: 'REF field with visible result text; do not invent Cite semantics',
      layer: 'L4',
      document: documentXml({
        paragraphs: [
          {
            bookmarkStart: { id: '3', name: 'refTarget' },
            runs: [{ text: 'TargetPara', rPr: bodyF }],
            bookmarkEnd: { id: '3' },
          },
          {
            innerXml: `<w:r>${rPrXml(bodyF)}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPrXml(bodyF)}<w:instrText xml:space="preserve"> REF refTarget </w:instrText></w:r><w:r>${rPrXml(bodyF)}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPrXml(bodyF)}<w:t>VisibleRefText</w:t></w:r><w:r>${rPrXml(bodyF)}<w:fldChar w:fldCharType="end"/></w:r>`,
          },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('target', { paraIndex: 0, text: 'TargetPara', rPr: bodyF }),
        loc('visible', { paraIndex: 1, text: 'VisibleRefText' }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['TargetPara', 'VisibleRefText'],
        astTypesMustNotInvent: ['Cite'],
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-14',
      file: 'semantic-toggles.docx',
      variable: 'bold, italic, strike, underline, code font, super and subscript',
      layer: 'L4',
      document: documentXml({
        paragraphs: [
          { runs: [{ text: 'BoldRun', rPr: { ...bodyF, b: true } }] },
          { runs: [{ text: 'ItalicRun', rPr: { ...bodyF, i: true } }] },
          { runs: [{ text: 'StrikeRun', rPr: { ...bodyF, strike: true } }] },
          { runs: [{ text: 'UnderRun', rPr: { ...bodyF, u: 'single' } }] },
          { runs: [{ text: 'CodeRun', rPr: { rFonts: { ascii: 'Courier New', hAnsi: 'Courier New' }, sz: '24' } }] },
          { runs: [{ text: 'SuperRun', rPr: { ...bodyF, vertAlign: 'superscript' } }] },
          { runs: [{ text: 'SubRun', rPr: { ...bodyF, vertAlign: 'subscript' } }] },
        ],
      }),
      styles: baseStyles(),
      objects: [
        loc('b', { paraIndex: 0, text: 'BoldRun' }),
        loc('i', { paraIndex: 1, text: 'ItalicRun' }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['BoldRun', 'ItalicRun', 'StrikeRun', 'UnderRun', 'CodeRun', 'SuperRun', 'SubRun'],
        astTypesInclude: ['Strong', 'Emph', 'Strikeout', 'Superscript', 'Subscript'],
        sourceFontAscii: 'Courier New',
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-15',
      file: 'header-textbox-chart.docx',
      variable: 'header text, a text box, and a chart part; unsupported objects must be reported',
      layer: 'L4',
      document: documentXml({
        rNs: true,
        paragraphs: [{ runs: [{ text: 'BodyVisibleReg15', rPr: bodyF }] }],
        extraBody: `<w:sectPr><w:headerReference w:type="default" r:id="rIdHdr"/></w:sectPr>`,
      }),
      styles: baseStyles(),
      extraParts: {
        'word/header1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr xmlns:w="${NS.w}">${paraXml({ runs: [{ text: 'HeaderSecret', rPr: bodyF }] })}</w:hdr>\n`,
        'word/charts/chart1.xml': `<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart/></c:chartSpace>\n`,
      },
      extraOverrides: [
        { part: '/word/header1.xml', type: CT.header },
        { part: '/word/charts/chart1.xml', type: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml' },
      ],
      extraDocRels: [
        { id: 'rIdHdr', type: REL.header, target: 'header1.xml' },
        { id: 'rIdChart', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart', target: 'charts/chart1.xml' },
      ],
      objects: [loc('body', { paraIndex: 0, text: 'BodyVisibleReg15', rPr: bodyF })],
      expect: {
        ...L1_NO_CSS,
        text: 'BodyVisibleReg15',
        diagnosticsCode: 'CHART_UNSUPPORTED',
        headerOrReported: 'HeaderSecret',
      },
    }),
  );

  out.push(
    fx({
      id: 'REG-16',
      file: 'repeatable-source-map.docx',
      variable: 'same file converted three times; source ids and content hash stay stable',
      layer: 'L4',
      document: documentXml({
        paragraphs: [
          { pStyle: 'Heading1', runs: [{ text: 'StableHeading', rPr: h1 }] },
          { pStyle: 'Normal', runs: [{ text: 'StableBody', rPr: bodyF }] },
        ],
      }),
      styles: baseStyles({ heading1Rpr: h1 }),
      objects: [
        loc('h', { paraIndex: 0, text: 'StableHeading', rPr: h1 }),
        loc('b', { paraIndex: 1, text: 'StableBody', rPr: bodyF }),
      ],
      expect: {
        ...L1_NO_CSS,
        textOrder: ['StableHeading', 'StableBody'],
        repeatableHash: true,
      },
    }),
  );

  return out;
}

function fnNoteRpr() {
  return { sz: '20', color: { val: '333333' } };
}

function expectedPayload(spec) {
  const input = spec.file ? `tests/fixtures/${spec.id}/${spec.file}` : `tests/fixtures/${spec.id}/`;
  const payload = {
    id: spec.id,
    input,
    profile: spec.profile,
    baseSizePt: spec.baseSizePt,
    layer: spec.layer,
    variable: spec.variable,
    expectedSource: 'fixture-design',
    notFromConverter: true,
    selector: spec.selector || (spec.objects[0] ? { sourceObjectId: spec.objects[0].sourceObjectId } : null),
    expect: spec.expect || {},
  };
  if (spec.expectByObjectId) payload.expectByObjectId = spec.expectByObjectId;
  if (spec.tolerance) payload.tolerance = spec.tolerance;
  if (spec.notes) payload.notes = spec.notes;
  if (spec.parameterizedOf) payload.parameterizedOf = spec.parameterizedOf;
  return payload;
}

function writeIndex(specs) {
  const lines = [
    '# Synthetic OOXML fixtures',
    '',
    'Generated by `node scripts/make-fixtures.mjs`. One main variable per package.',
    '`expected.json` values come from fixture design, ISO half-point arithmetic, and cited tint/shade goldens — not from running pandoc or the production resolver.',
    '',
    '| ID | File | Variable | Layer |',
    '| --- | --- | --- | --- |',
  ];
  for (const spec of specs) {
    const file = spec.file || '(sidecar files only)';
    lines.push(`| ${spec.id} | ${file} | ${spec.variable.replace(/\|/g, '\\|')} | ${spec.layer} |`);
  }
  lines.push('');
  return `${lines.join('\n')}\n`;
}

function cleanDir(dir, keep) {
  if (!fs.existsSync(dir)) return;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (keep.has(ent.name)) continue;
    fs.rmSync(path.join(dir, ent.name), { recursive: true, force: true });
  }
}

function main() {
  const specs = buildFixtures();
  cleanDir(FIX_DIR, new Set(['minimal']));
  cleanDir(EXP_DIR, new Set());
  fs.mkdirSync(FIX_DIR, { recursive: true });
  fs.mkdirSync(EXP_DIR, { recursive: true });

  let packed = 0;
  for (const spec of specs) {
    const dir = path.join(FIX_DIR, spec.id);
    fs.mkdirSync(dir, { recursive: true });
    const manifest = {
      id: spec.id,
      file: spec.file,
      variable: spec.variable,
      layer: spec.layer,
      profile: spec.profile,
      generatedBy: 'scripts/make-fixtures.mjs',
      objects: objMap(spec.objects || []),
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    if (spec.extraFiles) {
      for (const [name, data] of Object.entries(spec.extraFiles)) {
        const content = typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`;
        fs.writeFileSync(path.join(dir, name), content);
      }
    }
    if (!spec.skipZip) {
      const files = assembleFiles(spec.pack);
      const buf = zipDeflate(files);
      if (!spec.file) throw new Error(`${spec.id} missing file name`);
      fs.writeFileSync(path.join(dir, spec.file), buf);
      fs.writeFileSync(path.join(dir, 'document.xml'), files['word/document.xml']);
      packed += 1;
    }
    fs.writeFileSync(path.join(EXP_DIR, `${spec.id}.json`), `${JSON.stringify(expectedPayload(spec), null, 2)}\n`);
  }

  fs.writeFileSync(path.join(FIX_DIR, 'INDEX.md'), writeIndex(specs));

  const ids = specs.map((s) => s.id);
  process.stdout.write(`fixtures packed: ${packed}\n`);
  process.stdout.write(`fixture dirs: ${specs.length}\n`);
  process.stdout.write(`expected json: ${specs.length}\n`);
  process.stdout.write(`ids: ${ids.join(', ')}\n`);
}

main();
