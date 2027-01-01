// One bounded child process per metafile. No scripts or network in the DOM.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import { emfOrWmfToSvg } from 'emf-to-png';

const require = createRequire(import.meta.url);
const symbols = JSON.parse(fs.readFileSync(new URL('./symbol-map.json', import.meta.url)));
const fail = (message) => { throw new Error(message); };
const check = (condition, message) => { if (!condition) fail(message); };
const MAX = 16 * 1024 * 1024;

function inspectMetafile(b, kind) {
  check(b.length <= MAX, 'metafile exceeds 16 MiB');
  let width, height, pos, end, count = 0, expected, textRecords = 0;
  if (kind === 'wmf') {
    check(b.length >= 24, 'truncated WMF');
    pos = b.readUInt32LE(0) === 0x9ac6cdd7 ? 22 : 0;
    if (pos) {
      const inch = b.readUInt16LE(14);
      check(inch > 0, 'invalid WMF units');
      width = (b.readInt16LE(10) - b.readInt16LE(6)) * 96 / inch;
      height = (b.readInt16LE(12) - b.readInt16LE(8)) * 96 / inch;
      let checksum = 0;
      for (let i = 0; i < 20; i += 2) checksum ^= b.readUInt16LE(i);
      check(checksum === b.readUInt16LE(20), 'invalid WMF checksum');
    }
    check(b.length >= pos + 18 && [1,2].includes(b.readUInt16LE(pos)) && b.readUInt16LE(pos+2) === 9, 'invalid WMF header');
    end = pos + b.readUInt32LE(pos+6) * 2;
    check(end <= b.length, 'WMF size outside input');
    pos += 18;
  } else {
    check(b.length >= 88 && b.readUInt32LE(0) === 1 && b.readUInt32LE(40) === 0x464d4520, 'invalid EMF header');
    width = b.readInt32LE(16) - b.readInt32LE(8);
    height = b.readInt32LE(20) - b.readInt32LE(12);
    end = b.readUInt32LE(48); expected = b.readUInt32LE(52); pos = 0;
    check(end <= b.length && expected < 100000, 'invalid EMF length/count');
  }
  let eof = false;
  while (pos < end) {
    check(++count < 100000 && pos + (kind === 'wmf' ? 6 : 8) <= end, 'truncated record');
    const type = kind === 'wmf' ? b.readUInt16LE(pos+4) : b.readUInt32LE(pos);
    const size = kind === 'wmf' ? b.readUInt32LE(pos)*2 : b.readUInt32LE(pos+4);
    check(size >= (kind === 'wmf' ? 6 : 8) && pos + size <= end && size % 2 === 0, 'invalid record length');
    if (kind === 'wmf') {
      if (type === 0x20c && size >= 10 && !width) { height = Math.abs(b.readInt16LE(pos+6)); width = Math.abs(b.readInt16LE(pos+8)); }
      if (type === 0x2fb) {
        check(size >= 24, 'truncated font');
        const charset = b[pos+19];
        check([0,1,2].includes(charset), `unsupported WMF font charset ${charset}`);
      }
      if ([0x521,0xa32].includes(type)) textRecords++;
      eof = type === 0;
    } else {
      // Classical GDI path/text records supported by libemf2svg. Reject opaque,
      // embedded, EMF+, and bitmap operations rather than silently drop them.
      const supported = new Set([1,2,3,4,5,6,7,8,9,10,11,12,13,14,16,17,18,19,20,21,22,23,24,25,26,27,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,75,82,83,84,85,86,87,88,89,90,91,92,93,94,95,97,98,100,101,102,103,104,115,119]);
      check(supported.has(type), `unsupported EMF record ${type}`);
      if ([83,84].includes(type)) {
        check(size >= 76 && !(b.readUInt32LE(pos+52) & 0x10), 'EMF glyph-index text needs unavailable font outlines');
        textRecords++;
      }
      eof = type === 14;
    }
    pos += size;
    if (eof) break;
  }
  check(eof && pos === end && (!expected || count === expected), 'missing EOF or inconsistent record count');
  check(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 && width <= 16384 && height <= 16384, 'invalid or excessive drawing dimensions');
  return { width, height, textRecords };
}

function safeSvg(svg, kind, info) {
  check(Buffer.byteLength(svg) <= MAX && !/<!DOCTYPE|<!ENTITY/i.test(svg), 'unsafe or excessive SVG');
  if (/^<svg[\s>]/.test(svg) && !/^<svg[^>]*\bxmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const dom = new JSDOM(svg, { contentType: 'image/svg+xml' });
  const root = dom.window.document.documentElement;
  check(root.localName === 'svg', 'renderer did not return SVG');
  const allowed = new Set('svg g defs path rect circle ellipse line polyline polygon text tspan clipPath mask pattern linearGradient radialGradient stop use image filter feFlood feComposite feMerge feMergeNode title desc'.split(' '));
  const elements = [root, ...root.querySelectorAll('*')];
  for (const el of elements) {
    check(allowed.has(el.localName), `unsafe SVG element ${el.localName}`);
    for (const a of [...el.attributes]) {
      check(!/^on/i.test(a.name), 'SVG event handler');
      if (/href$/i.test(a.name)) check(/^#[\w.-]+$/.test(a.value) || (el.localName === 'image' && /^data:image\/(png|jpeg|bmp);base64,[A-Za-z0-9+/=]+$/.test(a.value)), 'external SVG reference');
      check(!/@import|javascript:|expression\s*\(/i.test(a.value), 'unsafe SVG style');
      for (const match of a.value.matchAll(/url\s*\(([^)]*)\)/gi)) check(/^['"]?#[\w.-]+['"]?$/.test(match[1].trim()), 'external SVG style resource');
    }
  }
  for (const el of elements.filter(el => ['text','tspan'].includes(el.localName))) {
    const font = el.getAttribute('font-family') || el.closest('[font-family]')?.getAttribute('font-family') || '';
    check(!/MT Extra|Wingdings|Webdings|Euclid|MathType/i.test(font), `unmapped preview font ${font}`);
    if (/\bSymbol\b/i.test(font)) {
      for (const node of el.childNodes) if ([3,4].includes(node.nodeType)) {
        node.textContent = [...node.textContent].map(c => {
          const code = c.codePointAt(0);
          // EMF libraries may already emit Unicode; WMFJS emits byte positions.
          if (kind === 'emf' && code > 255 && code < 0xf000) return c;
          const mapped = symbols[String(code >= 0xf000 ? code - 0xf000 : code)];
          check(mapped !== undefined && !(mapped >= 0xe000 && mapped <= 0xf8ff), 'unknown Symbol font position');
          return String.fromCodePoint(mapped);
        }).join('');
      }
      el.setAttribute('font-family', 'STIX Two Math, Cambria Math, serif');
    } else if (kind === 'wmf') {
      for (const node of el.childNodes) if ([3,4].includes(node.nodeType)) node.textContent = new TextDecoder('windows-1252', { fatal: true }).decode(Uint8Array.from([...node.textContent].map(c => c.charCodeAt(0))));
    }
    check(!/[\ufffd\ue000-\uf8ff]/u.test(el.textContent), 'unmapped glyph in SVG text');
  }
  check(elements.some(el => ['path','rect','circle','ellipse','line','polyline','polygon','text','image'].includes(el.localName)), 'empty SVG rendering');
  if (info.textRecords) check(elements.some(el => el.localName === 'text' && el.textContent.trim()), 'renderer lost metafile text');
  root.setAttribute('width', `${info.width}px`); root.setAttribute('height', `${info.height}px`);
  root.setAttribute('role', 'img');
  const result = root.outerHTML; dom.window.close();
  return result;
}

try {
  const [input, output, kind] = process.argv.slice(2);
  check(['wmf','emf'].includes(kind), 'unknown metafile format');
  const bytes = fs.readFileSync(input);
  const info = inspectMetafile(bytes, kind);
  let svg;
  if (kind === 'wmf') {
    const logs = [];
    console.log = (...args) => logs.push(args.join(' '));
    const dom = new JSDOM(''); globalThis.document = dom.window.document;
    const WMFJS = require('rtf.js/dist/WMFJS.bundle.js');
    WMFJS.loggingEnabled(true);
    const renderer = new WMFJS.Renderer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset+bytes.byteLength));
    svg = renderer.render({ width: `${info.width}px`, height: `${info.height}px`, xExt: info.width, yExt: info.height, mapMode: 8 }).outerHTML;
    const skipped = logs.filter(x => /\[WMF\].* record \(0x/i.test(x) && !/META_ESCAPE/.test(x));
    check(!skipped.length, `renderer skipped records: ${skipped.slice(0,3).join('; ')}`);
    dom.window.close();
  } else svg = await emfOrWmfToSvg('emf', new Uint8Array(bytes), 96);
  fs.writeFileSync(output, safeSvg(svg, kind, info));
  process.stdout.write(JSON.stringify({ ok: true, ...info }));
} catch (err) {
  process.stdout.write(JSON.stringify({ ok: false, message: String(err.message).slice(0,1000) }));
  process.exitCode = 1;
}
