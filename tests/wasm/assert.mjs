import { tokenizePath } from '../../scripts/lib/test-assert.mjs';

export {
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
  failedAssertion,
  getAt,
  inspectValue,
  passedAssertion,
} from '../../scripts/lib/test-assert.mjs';

function isPlain(v) {
  return v != null && typeof v === 'object';
}

export function walk(value, visit, path = '$') {
  visit(value, path);
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, visit, `${path}[${i}]`));
    return;
  }
  if (!isPlain(value)) return;
  for (const [k, v] of Object.entries(value)) {
    const next = /^\d+$/.test(k) ? `${path}[${k}]` : `${path}.${k}`;
    walk(v, visit, next);
  }
}

export function extractText(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number' || typeof node === 'boolean') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (!isPlain(node)) return '';
  if (node.t === 'Str' && typeof node.c === 'string') return node.c;
  if (node.t === 'Space') return ' ';
  if (node.t === 'SoftBreak' || node.t === 'LineBreak') return ' ';
  if (Object.prototype.hasOwnProperty.call(node, 'c')) return extractText(node.c);
  if (node.blocks) return extractText(node.blocks);
  if (node.meta && node.blocks) return extractText(node.blocks);
  return '';
}

export function collectDataDocx(value) {
  const hits = [];
  walk(value, (node, path) => {
    if (Array.isArray(node) && node.length >= 2 && typeof node[0] === 'string' && node[0].startsWith('data-docx-')) {
      hits.push({ path, key: node[0], value: node[1] });
    }
    if (isPlain(node) && !Array.isArray(node)) {
      for (const k of Object.keys(node)) {
        if (k.startsWith('data-docx-')) {
          hits.push({ path: `${path}.${k}`, key: k, value: node[k] });
        }
      }
    }
    if (typeof node === 'string' && node.startsWith('data-docx-')) {
      hits.push({ path, key: node, value: true });
    }
  });
  return hits;
}

const FONT_SIZE_RE = /font-size\s*:\s*([0-9.]+)(rem|em|px|pt)\b/i;
const BARE_SIZE_RE = /^([0-9.]+)(rem|em|px|pt)$/i;

export function collectCssFontSizes(value) {
  const hits = [];
  walk(value, (node, path) => {
    if (typeof node !== 'string') return;
    const re = /font-size\s*:\s*([0-9.]+)(rem|em|px|pt)\b/gi;
    let m;
    while ((m = re.exec(node))) {
      hits.push({ path, value: `${m[1]}${m[2].toLowerCase()}`, raw: m[0] });
    }
    if (/cssFontSize|fontSize|font-size/i.test(path) && BARE_SIZE_RE.test(node.trim())) {
      hits.push({ path, value: node.trim().toLowerCase(), raw: node });
    }
  });
  return hits;
}

export function collectEffectiveSizes(value) {
  const hits = [];
  walk(value, (node, path) => {
    if (!isPlain(node) || Array.isArray(node)) return;
    if (Object.prototype.hasOwnProperty.call(node, 'effectiveSizePt')) {
      hits.push({ path: `${path}.effectiveSizePt`, value: node.effectiveSizePt });
    }
    if (Object.prototype.hasOwnProperty.call(node, 'effectivePt')) {
      hits.push({ path: `${path}.effectivePt`, value: node.effectivePt });
    }
    if (Object.prototype.hasOwnProperty.call(node, 'cssFontSize')) {
      hits.push({ path: `${path}.cssFontSize`, value: node.cssFontSize });
    }
  });
  return hits;
}

export function jsonHasEmRemFontSize(value) {
  return collectCssFontSizes(value).some((h) => h.value.endsWith('em') || h.value.endsWith('rem'));
}

export function stringifyAst(ast) {
  return JSON.stringify(ast);
}

export function parseJsonBlobs(text) {
  const blobs = [];
  const s = String(text || '');
  for (const line of s.split(/\n/)) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('{') || t.startsWith('[')) {
      try {
        blobs.push(JSON.parse(t));
      } catch {
        /* ignore non-json log lines */
      }
    }
  }
  if (blobs.length === 0) {
    const start = s.search(/[\[{]/);
    if (start >= 0) {
      try {
        blobs.push(JSON.parse(s.slice(start)));
      } catch {
        /* ignore */
      }
    }
  }
  return blobs;
}

export function flattenDiagnostics(blobs) {
  const out = [];
  for (const b of blobs) {
    if (Array.isArray(b)) {
      for (const item of b) {
        if (item && typeof item === 'object' && item.code) out.push(item);
      }
    } else if (b && typeof b === 'object' && b.code) {
      out.push(b);
    }
  }
  return out;
}

export function readUleb(buf, i) {
  let result = 0;
  let shift = 0;
  while (i < buf.length) {
    const b = buf[i];
    i += 1;
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: result, next: i };
    shift += 7;
    if (shift > 35) throw new Error('invalid LEB128');
  }
  throw new Error('truncated LEB128');
}

export function parseWasmImports(buf) {
  if (buf.length < 8) throw new Error('wasm too small');
  if (buf[0] !== 0x00 || buf[1] !== 0x61 || buf[2] !== 0x73 || buf[3] !== 0x6d) {
    throw new Error('not a wasm module');
  }
  let i = 8;
  const imports = [];
  while (i < buf.length) {
    const id = buf[i];
    i += 1;
    const size = readUleb(buf, i);
    i = size.next;
    const end = i + size.value;
    const payload = buf.subarray(i, end);
    i = end;
    if (id !== 2) continue;
    let j = 0;
    const count = readUleb(payload, j);
    j = count.next;
    const decoder = new TextDecoder('utf-8');
    const readStr = () => {
      const ln = readUleb(payload, j);
      j = ln.next;
      const s = decoder.decode(payload.subarray(j, j + ln.value));
      j += ln.value;
      return s;
    };
    for (let n = 0; n < count.value; n += 1) {
      const mod = readStr();
      const name = readStr();
      const kind = payload[j];
      j += 1;
      if (kind === 0) {
        j = readUleb(payload, j).next;
      } else if (kind === 1) {
        j += 1;
        const lim = payload[j];
        j += 1;
        j = readUleb(payload, j).next;
        if (lim === 1) j = readUleb(payload, j).next;
      } else if (kind === 2) {
        const lim = payload[j];
        j += 1;
        j = readUleb(payload, j).next;
        if (lim === 1) j = readUleb(payload, j).next;
      } else if (kind === 3) {
        j += 2;
      } else {
        break;
      }
      imports.push({ module: mod, name, kind });
    }
    break;
  }
  return imports;
}

export function getAtLoose(obj, path) {
  const parts = tokenizePath(path);
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

export { FONT_SIZE_RE };
