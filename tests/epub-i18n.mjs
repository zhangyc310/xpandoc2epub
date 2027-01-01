// Exercise project WASM, Lua normalization, CSS and EPUB3 writer for
// internationalization (RTL paragraphs/tables, language tags, cs font/size,
// CJK autoSpace, and spaceless Southeast Asian script justification).
// Independent synthetic probes; do not depend on probe/C16-国际化.docx.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {JSDOM} from 'jsdom';
import {zipDeflate} from '../scripts/lib/zip-minimal.mjs';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const r = (text, pr = '') =>
  '<w:r>' + (pr ? '<w:rPr>' + pr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + text + '</w:t></w:r>';
const p = (body, pr = '') =>
  '<w:p>' + (pr ? '<w:pPr>' + pr + '</w:pPr>' : '') + body + '</w:p>';

const defaultStylesXml =
  '<w:styles xmlns:w="' + w + '">' +
  '<w:docDefaults>' +
    '<w:rPrDefault><w:rPr>' +
      '<w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>' +
      '<w:sz w:val="21"/><w:szCs w:val="21"/>' +
      '<w:lang w:val="en-US" w:eastAsia="zh-CN" w:bidi="ar-SA"/>' +
    '</w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:jc w:val="both"/></w:pPr></w:pPrDefault>' +
  '</w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
  '<w:style w:type="paragraph" w:customStyle="1" w:styleId="RtlPara">' +
    '<w:name w:val="RtlPara"/><w:basedOn w:val="Normal"/>' +
    '<w:pPr><w:bidi/></w:pPr>' +
  '</w:style>' +
  '<w:style w:type="table" w:customStyle="1" w:styleId="RtlTbl">' +
    '<w:name w:val="RtlTbl"/>' +
    '<w:tblPr><w:bidiVisual/>' +
      '<w:tblBorders>' +
        '<w:top w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:left w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:bottom w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:right w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:insideH w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:insideV w:val="single" w:sz="4" w:color="000000"/>' +
      '</w:tblBorders>' +
    '</w:tblPr>' +
  '</w:style>' +
  '</w:styles>';

function buildDocx(bodyXml, stylesXml = defaultStylesXml) {
  return zipDeflate({
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '</Types>',
    '_rels/.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="r1" Type="' + rel + '/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>',
    'word/_rels/document.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="r1" Type="' + rel + '/styles" Target="styles.xml"/>' +
      '</Relationships>',
    'word/styles.xml': stylesXml,
    'word/document.xml':
      '<w:document xmlns:w="' + w + '"><w:body>' + bodyXml + '</w:body></w:document>',
  });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-i18n-'));

function convert(name, bodyXml) {
  const input = path.join(dir, name + '.docx');
  const epub = path.join(dir, name + '.epub');
  const report = path.join(dir, name);
  fs.writeFileSync(input, buildDocx(bodyXml));
  execFileSync(
    process.execPath,
    [
      'packages/cli/pandoc-plus.mjs',
      '--profile=epub',
      '--preserve-font',
      '--preserve-color',
      '--preserve-font-size',
      '--report=' + report,
      input,
      '-o',
      epub,
    ],
    {stdio: 'pipe'}
  );
  if (process.env.EPUBCHECK_JAR) {
    execFileSync('java', ['-jar', process.env.EPUBCHECK_JAR, epub, '--usage'], {stdio: 'inherit'});
  }
  const read = entry => execFileSync('unzip', ['-p', epub, entry], {encoding: 'utf8'});
  const chapter = read('EPUB/text/ch001.xhtml');
  assert.doesNotMatch(chapter, /data-docx-|<script/);
  const doc = new JSDOM(chapter, {contentType: 'application/xhtml+xml'}).window.document;
  const source = JSON.parse(fs.readFileSync(path.join(report, 'source.json'), 'utf8'));
  const css = read('EPUB/styles/*.css');
  return {doc, source, css, chapter};
}

function cssRuleFor(css, cls) {
  const m = css.match(new RegExp('\\.' + cls + '\\{([^}]*)\\}'));
  return m ? m[1] : '';
}

try {
  // 1. RTL paragraphs: direct bidi, inherited style bidi, override bidi=0, logical indent swap, cs font
  const rtlPara = convert(
    'rtl-para',
    p(r('中文说明段')) +
    p(
      r('تجربة نص عربي 42 ', '<w:rFonts w:cs="Arial"/><w:rtl/>') +
      r('Alpha 99') +
      r(' .', '<w:rFonts w:cs="Arial"/><w:rtl/>'),
      '<w:bidi/><w:spacing w:after="200"/><w:ind w:left="720" w:right="360"/>'
    ) +
    p(
      r('בדיקת עברית.', '<w:rFonts w:cs="Arial"/><w:rtl/><w:lang w:bidi="he-IL"/>'),
      '<w:pStyle w:val="RtlPara"/>'
    ) +
    p(
      r('Override back to LTR'),
      '<w:pStyle w:val="RtlPara"/><w:bidi w:val="0"/>'
    )
  );
  const rtlDivs = [...rtlPara.doc.querySelectorAll('div[dir="rtl"]')];
  assert.equal(rtlDivs.length, 2, 'two RTL paragraph wrappers expected');
  const firstRtlCls = [...rtlDivs[0].classList].find(c => c.startsWith('docx-s-'));
  const firstRtlCss = cssRuleFor(rtlPara.css, firstRtlCls);
  assert.match(firstRtlCss, /margin-right:36pt/, 'RTL left indent maps to start (margin-right)');
  assert.match(firstRtlCss, /margin-left:18pt/, 'RTL right indent maps to end (margin-left)');
  const arSpan = rtlDivs[0].querySelector('span[lang="ar-SA"]');
  assert.ok(arSpan, 'Arabic run carries lang="ar-SA"');
  const arCls = [...arSpan.classList].find(c => c.startsWith('docx-s-'));
  assert.match(cssRuleFor(rtlPara.css, arCls), /font-family:"Arial"/, 'RTL run picks w:cs font Arial');
  const embeddedLtr = rtlDivs[0].querySelector('span[dir="ltr"]');
  assert.ok(embeddedLtr, 'non-RTL run inside bidi paragraph is grouped in span[dir="ltr"]');
  assert.match(embeddedLtr.textContent, /Alpha 99/);
  const heSpan = rtlDivs[1].querySelector('span[lang="he-IL"]');
  assert.ok(heSpan, 'Hebrew run carries lang="he-IL"');
  const ltrOverride = rtlPara.doc.querySelector('div[dir="ltr"]');
  assert.ok(ltrOverride, 'explicit bidi=0 overrides RtlPara style to dir="ltr"');
  assert.match(ltrOverride.textContent, /Override back to LTR/);

  // 2. RTL tables: direct bidiVisual + style-inherited bidiVisual + LTR cell isolation + outer borders
  const makeTbl = (prXml) =>
    '<w:tbl>' +
      '<w:tblPr>' + prXml + '<w:tblW w:w="9000" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>' +
      '<w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
      '<w:tr>' +
        '<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>' +
          p(r('أول', '<w:rFonts w:cs="Arial"/><w:rtl/>'), '<w:bidi/>') +
        '</w:tc>' +
        '<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>' +
          p(r('ثاني', '<w:rFonts w:cs="Arial"/><w:rtl/>'), '<w:bidi/>') +
        '</w:tc>' +
        '<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>' +
          p(r('LTR cell')) +
        '</w:tc>' +
      '</w:tr>' +
    '</w:tbl>';
  const rtlTbl = convert(
    'rtl-table',
    p(r('表格测试')) +
    makeTbl(
      '<w:bidiVisual/>' +
      '<w:tblBorders>' +
        '<w:top w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:left w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:bottom w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:right w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:insideH w:val="single" w:sz="4" w:color="000000"/>' +
        '<w:insideV w:val="single" w:sz="4" w:color="000000"/>' +
      '</w:tblBorders>'
    ) +
    makeTbl('<w:tblStyle w:val="RtlTbl"/>')
  );
  const tables = [...rtlTbl.doc.querySelectorAll('table')];
  assert.equal(tables.length, 2);
  for (const tbl of tables) {
    assert.equal(tbl.getAttribute('dir'), 'rtl', 'bidiVisual table must have dir="rtl"');
    const cells = [...tbl.querySelectorAll('th,td')];
    assert.equal(cells.length, 3);
    // Col 1 (visually rightmost) must have outer border-right; Col 3 (visually leftmost) must have outer border-left
    const c1Css = cssRuleFor(rtlTbl.css, [...cells[0].classList].find(c => c.startsWith('docx-s-')));
    const c3Css = cssRuleFor(rtlTbl.css, [...cells[2].classList].find(c => c.startsWith('docx-s-')));
    assert.match(c1Css, /border-right:0\.5pt solid #000000/, 'RTL col 1 keeps right outer border');
    assert.match(c3Css, /border-left:0\.5pt solid #000000/, 'RTL col 3 keeps left outer border');
    assert.ok(cells[0].querySelector('[dir="rtl"]'), 'RTL cell paragraph keeps dir="rtl"');
    assert.ok(cells[2].querySelector('[dir="ltr"]'), 'LTR cell inside RTL table is isolated with dir="ltr"');
  }
  assert.match(rtlTbl.css, /text-align:\s*start/, 'base table CSS uses logical text-align: start');

  // 3. CJK autoSpaceDE / autoSpaceDN four states
  const autoSpace = convert(
    'cjk-autospace',
    p(r('中文ABC123测试'), '<w:spacing w:after="200"/>') +
    p(r('中文ABC123测试'), '<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:spacing w:after="200"/>') +
    p(r('中文ABC123测试'), '<w:autoSpaceDE w:val="0"/><w:spacing w:after="200"/>') +
    p(r('中文ABC123测试'), '<w:autoSpaceDN w:val="0"/><w:spacing w:after="200"/>')
  );
  const asDivs = [...autoSpace.doc.querySelectorAll('div.docx-p')];
  assert.equal(asDivs.length, 4);
  const asRule = i => cssRuleFor(autoSpace.css, [...asDivs[i].classList].find(c => c.startsWith('docx-s-')));
  assert.match(asRule(0), /text-autospace:normal/);
  assert.match(asRule(1), /text-autospace:no-autospace/);
  assert.match(asRule(2), /text-autospace:ideograph-numeric/);
  assert.match(asRule(3), /text-autospace:ideograph-alpha/);

  // 4. Multi-language spans, cs szCs sizing, and spaceless Thai justification
  const thaiLong = 'ทดสอบภาษาไทย ภาษาไทยเป็นภาษาที่ไม่มีการเว้นวรรคระหว่างคำจึงต้องตัดคำตามพจนานุกรม';
  const multi = convert(
    'multilang-complex',
    p(
      r('混排：') +
      r('English, ') +
      r('日本語、', '<w:rFonts w:eastAsia="MS Mincho" w:hint="eastAsia"/><w:lang w:eastAsia="ja-JP"/>') +
      r('한국어、', '<w:rFonts w:eastAsia="Malgun Gothic" w:hint="eastAsia"/><w:lang w:eastAsia="ko-KR"/>') +
      r('العربية', '<w:rFonts w:cs="Arial"/><w:rtl/>'),
      '<w:spacing w:after="200"/>'
    ) +
    p(
      r('नमस्ते दुनिया।', '<w:rFonts w:cs="Nirmala UI"/><w:sz w:val="21"/><w:szCs w:val="32"/><w:cs/><w:lang w:bidi="hi-IN"/>'),
      '<w:spacing w:after="200"/>'
    ) +
    p(
      r(thaiLong, '<w:rFonts w:cs="Tahoma"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:cs/><w:lang w:bidi="th-TH"/>'),
      '<w:spacing w:after="200"/>'
    ) +
    p(
      r(thaiLong, '<w:rFonts w:cs="Tahoma"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:cs/><w:lang w:bidi="th-TH"/>'),
      '<w:jc w:val="both"/><w:spacing w:after="200"/>'
    )
  );
  assert.ok(multi.doc.querySelector('span[lang="ja-JP"]'), 'Japanese span has lang="ja-JP"');
  assert.ok(multi.doc.querySelector('span[lang="ko-KR"]'), 'Korean span has lang="ko-KR"');
  assert.ok(multi.doc.querySelector('span[lang="ar-SA"]'), 'Arabic span has lang="ar-SA"');
  const hiSpan = multi.doc.querySelector('span[lang="hi-IN"]');
  assert.ok(hiSpan, 'Hindi span has lang="hi-IN"');
  const hiCss = cssRuleFor(multi.css, [...hiSpan.classList].find(c => c.startsWith('docx-s-')));
  assert.match(hiCss, /font-family:"Nirmala UI"/, 'Hindi cs run uses Nirmala UI');
  assert.match(hiCss, /font-size:1\.1429em/, 'Hindi cs run uses szCs=32 (16pt / auto-detected 14pt base, not sz=21)');
  const thSpans = [...multi.doc.querySelectorAll('span[lang="th-TH"]')];
  assert.equal(thSpans.length, 2, 'both Thai spans carry lang="th-TH"');
  const thDivDefault = thSpans[0].closest('div.docx-p');
  const thDivExplicit = thSpans[1].closest('div.docx-p');
  const thDefaultCss = cssRuleFor(multi.css, [...thDivDefault.classList].find(c => c.startsWith('docx-s-')));
  const thExplicitCss = cssRuleFor(multi.css, [...thDivExplicit.classList].find(c => c.startsWith('docx-s-')));
  assert.match(thDefaultCss, /text-align:start/, 'docDefaults jc=both on Thai falls back to text-align:start');
  assert.match(thExplicitCss, /text-align:justify/, 'explicit jc=both on Thai keeps text-align:justify');
  assert.match(thExplicitCss, /text-justify:inter-character/, 'explicit jc=both on Thai adds inter-character');

  console.log('PASS: RTL paragraphs/tables, bidi cell isolation, CJK autoSpace, multi-lang tags, cs szCs/font, and Thai justification');
} finally {
  fs.rmSync(dir, {recursive: true, force: true});
}
