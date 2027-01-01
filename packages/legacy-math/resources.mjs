import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const worker = fileURLToPath(new URL('./preview-worker.mjs', import.meta.url));
const hash = b => createHash('sha256').update(b).digest('hex');
const walk = (value, visit) => {
  if (!value || typeof value !== 'object') return;
  visit(value);
  for (const child of Object.values(value)) {
    if (Array.isArray(child)) child.forEach(x => walk(x, visit));
    else if (child && typeof child === 'object') walk(child, visit);
  }
};
function localAsset(jobDir, name) {
  if (typeof name !== 'string' || /^[a-z]+:/i.test(name) || name.includes('\\')) return null;
  const abs = path.resolve(jobDir, name);
  if (!abs.startsWith(path.resolve(jobDir, 'assets') + path.sep)) return null;
  return fs.existsSync(abs) && fs.statSync(abs).isFile() ? abs : null;
}

/** Resolve only media extracted by the reader. Never open a DOCX relationship URL. */
export function processLegacyMath(ast, jobDir) {
  const events = [], cache = new Map(), handledImages = new Set();
  let degraded = 0, sequence = 0;
  function convertImage(image) {
    const source = image.c[2][0];
    const file = localAsset(jobDir, source);
    if (!file) return { ok: false, message: 'preview media missing' };
    const kind = path.extname(file).slice(1).toLowerCase();
    if (['png','jpg','jpeg','gif'].includes(kind)) return { ok: true, path: source, format: kind };
    if (!['wmf','emf'].includes(kind)) return { ok: false, message: `unsupported preview format ${kind}` };
    const key = hash(fs.readFileSync(file));
    if (!cache.has(key)) {
      const rel = `assets/legacy-math/${key}.svg`, output = path.join(jobDir, rel);
      fs.mkdirSync(path.dirname(output), { recursive: true });
      const r = spawnSync(process.execPath, ['--max-old-space-size=192', worker, file, output, kind], { encoding: 'utf8', timeout: 15000, maxBuffer: 1024*1024 });
      let result;
      try { result = JSON.parse(r.stdout); } catch { result = { ok: false, message: r.error?.message || r.stderr || 'preview renderer failed' }; }
      if (r.status !== 0 || !result.ok || !fs.existsSync(output)) cache.set(key, { ok: false, message: String(result.message || 'preview renderer failed').slice(0,1000) });
      else cache.set(key, { ok: true, path: rel, format: 'svg', renderer: kind === 'wmf' ? 'rtf.js@3.0.9' : 'emf-to-png@0.2.1', width: result.width, height: result.height });
    }
    const result = cache.get(key);
    if (result.ok) image.c[2][0] = result.path;
    return result;
  }
  walk(ast, node => {
    if (node.t !== 'Span' || !node.c?.[0]?.[1]?.includes('legacy-math')) return;
    const attr = node.c[0], attrs = Object.fromEntries(attr[2]);
    if (attrs['data-math-protocol'] !== '1') throw new Error('unsupported legacy math protocol');
    const id = ++sequence;
    const event = { code: 'MATH_CONVERTED', severity: 'info', stage: 'math-resources', property: 'math', action: 'converted', formula: id, sourcePart: attrs['data-math-source'], container: attrs['data-math-container'], mtefVersion: Number(attrs['data-mtef-version']) || null, producer: attrs['data-math-producer'] || null, notes: attrs['data-math-notes'] || null };
    for (const kind of ['original','preview']) {
      const original = attrs[`data-math-${kind}`];
      if (!original) continue;
      const rel = localAsset(jobDir, original) ? original : `assets/${original}`;
      const file = localAsset(jobDir, rel);
      if (file) { attrs[`data-math-${kind}`] = rel; event[kind] = { path: rel, sha256: hash(fs.readFileSync(file)) }; }
      else event[`${kind}Missing`] = true;
    }
    if (attrs['data-math-status'] !== 'converted') {
      degraded++;
      let image;
      walk(node.c[1], n => { if (n.t === 'Image') { image = n; handledImages.add(n); } });
      const result = image ? convertImage(image) : { ok: false, message: 'no original preview available' };
      event.reason = { code: attrs['data-math-error'], offset: Number(attrs['data-math-error-offset']) || 0, message: attrs['data-math-error-message'] };
      event.severity = 'warning';
      if (result.ok) {
        attrs['data-math-status'] = 'preview'; attrs['data-math-display-preview'] = result.path;
        Object.assign(event, { code: 'MATH_PREVIEW_FALLBACK', action: 'preview', rendering: result });
      } else {
        attrs['data-math-status'] = 'failed'; attrs['data-math-preview-error'] = result.message;
        node.c[1] = [{ t: 'Str', c: `[公式无法显示：${attrs['data-math-error'] || 'MATH_INVALID'}；${result.message}]` }];
        Object.assign(event, { code: 'MATH_FAILED', action: 'placeholder', previewError: result.message });
      }
    }
    attr[2] = Object.entries(attrs);
    events.push(event);
  });
  // Ordinary metafile images share the same display conversion (including a
  // malformed WMF for which no embedded formula could be identified).
  walk(ast, node => {
    if (node.t !== 'Image' || handledImages.has(node) || !/\.(wmf|emf)$/i.test(node.c[2][0])) return;
    const original = node.c[2][0], result = convertImage(node);
    events.push({ code: result.ok ? 'METAFILE_CONVERTED' : 'METAFILE_FAILED', severity: result.ok ? 'info' : 'warning', stage: 'math-resources', action: result.ok ? 'preview' : 'placeholder', sourcePart: original, rendering: result });
    if (!result.ok) { degraded++; node.t = 'Span'; node.c = [['',['metafile-failed'],[]],[{t:'Str',c:`[图片无法显示：${result.message}]`}]]; }
  });
  return { ast, events, degraded };
}

/** Only publish image files referenced in the final AST; binary originals stay
 * in the report bundle. EPUB's writer performs its own image collection. */
export function prepareDisplayAssets(ast, jobDir) {
  const root = path.join(jobDir, 'display-assets');
  walk(ast, node => {
    if (node.t !== 'Image') return;
    const rel = node.c[2][0], source = localAsset(jobDir, rel);
    if (!source) return;
    const dest = path.join(root, path.relative(path.join(jobDir, 'assets'), source));
    fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(source, dest);
  });
  return fs.existsSync(root) ? root : null;
}
