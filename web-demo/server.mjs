#!/usr/bin/env node
// Local-only DOCX convert demo. Same engine as CLI (pandoc-plus + Wasmtime).
// Bind 127.0.0.1. Does not upload anywhere.

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sha256File } from '../packages/conversion-contract/index.mjs';
import { buildPreviewHtml, findKatexDir, inlinePreviewImages } from './preview.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 8765;
const MAX_BYTES = 100 * 1024 * 1024;
const PLUS = path.join(ROOT, 'packages', 'cli', 'pandoc-plus.mjs');
const INDEX = path.join(ROOT, 'web-demo', 'index.html');
const MATH_PREVIEW_JS = path.join(ROOT, 'web-demo', 'math-preview.js');
const WASM = path.join(ROOT, 'dist', 'pandoc.wasm');
const KATEX_DIR = findKatexDir(ROOT);
const MIME = {
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const PRESERVE = {
  font: '--preserve-font',
  color: '--preserve-color',
  size: '--preserve-font-size',
  highlight: '--preserve-highlight',
};

function send(res, status, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  res.writeHead(status, {
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(buf);
}

function sendJson(res, status, obj) {
  send(res, status, `${JSON.stringify(obj, null, 2)}\n`, {
    'Content-Type': 'application/json; charset=utf-8',
  });
}

function safeName(raw) {
  const base = path.basename(String(raw || 'upload.docx')).replace(/[^\w.\u4e00-\u9fff-]+/g, '_');
  return base.toLowerCase().endsWith('.docx') ? base : `${base}.docx`;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) {
        reject(Object.assign(new Error('body too large'), { code: 'BUDGET' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function runPlus(args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [PLUS, ...args], {
      cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
    }, 120000);
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, stdout, stderr });
    });
  });
}

function parseBoolList(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

async function handleConvert(req, res, url) {
  const to = (url.searchParams.get('to') || 'html').toLowerCase();
  if (to !== 'html' && to !== 'epub' && to !== 'json') {
    sendJson(res, 400, { error: 'to must be html, epub, or json' });
    return;
  }
  const profile = url.searchParams.get('profile') || 'academic';
  if (!['academic', 'web', 'epub'].includes(profile)) {
    sendJson(res, 400, { error: 'unknown profile' });
    return;
  }
  let body;
  try {
    body = await readBody(req, MAX_BYTES);
  } catch (err) {
    sendJson(res, err.code === 'BUDGET' ? 413 : 400, { error: err.message });
    return;
  }
  if (!body.length) {
    sendJson(res, 400, { error: 'empty body' });
    return;
  }

  const job = fs.mkdtempSync(path.join(os.tmpdir(), 'xpandoc-web-'));
  const filename = safeName(req.headers['x-filename'] || url.searchParams.get('filename'));
  const input = path.join(job, filename);
  const ext = to === 'epub' ? '.epub' : to === 'json' ? '.json' : '.html';
  const output = path.join(job, `out${ext}`);
  const report = path.join(job, 'report');
  fs.writeFileSync(input, body);

  const args = [`--profile=${profile}`, '--report', report, input, '-o', output];
  for (const key of parseBoolList(url.searchParams.get('preserve'))) {
    if (PRESERVE[key]) args.unshift(PRESERVE[key]);
  }

  const ran = await runPlus(args, ROOT);
  const html = fs.existsSync(output) && ext === '.html' ? inlinePreviewImages(fs.readFileSync(output, 'utf8'), path.dirname(output)) : null;
  const cssPath = [
    path.join(path.dirname(output), 'styles.css'),
    path.join(report, 'styles.css'),
  ].find((p) => fs.existsSync(p));
  const css = cssPath ? fs.readFileSync(cssPath, 'utf8') : '';
  let diagnostics = null;
  const diagFile = path.join(report, 'diagnostics.json');
  if (fs.existsSync(diagFile)) {
    try { diagnostics = JSON.parse(fs.readFileSync(diagFile, 'utf8')); } catch { /* ignore */ }
  }

  try {
    if (ran.status === 0 && to === 'epub' && fs.existsSync(output)) {
      const buf = fs.readFileSync(output);
      send(res, 200, buf, {
        'Content-Type': 'application/epub+zip',
        'Content-Disposition': `attachment; filename="${path.basename(filename, '.docx')}.epub"`,
      });
      return;
    }
    if (ran.status === 0 && to === 'json' && fs.existsSync(output)) {
      sendJson(res, 200, {
        ok: true,
        status: 0,
        filename,
        json: JSON.parse(fs.readFileSync(output, 'utf8')),
        diagnostics,
        stderr: ran.stderr.slice(-4000),
      });
      return;
    }
    const hasMath = Boolean(html && /<math[\s>]/i.test(html));
    sendJson(res, ran.status === 0 ? 200 : 500, {
      ok: ran.status === 0,
      status: ran.status,
      filename,
      html,
      css,
      hasMath,
      katex: Boolean(KATEX_DIR),
      previewHtml: html
        ? buildPreviewHtml({ html, css, katex: Boolean(KATEX_DIR) && hasMath })
        : null,
      diagnostics,
      stderr: ran.stderr.slice(-4000),
    });
  } finally {
    fs.rmSync(job, { recursive: true, force: true });
  }
}

function handleStatus(res) {
  const wasmExists = fs.existsSync(WASM);
  sendJson(res, 200, {
    ok: wasmExists,
    host: HOST,
    port: PORT,
    wasm: wasmExists ? { path: 'dist/pandoc.wasm', sha256: sha256File(WASM), bytes: fs.statSync(WASM).size } : null,
    bind: `${HOST}:${PORT}`,
    engine: 'pandoc-plus + Wasmtime (same as CLI tests)',
    katex: Boolean(KATEX_DIR),
  });
}

function safeJoin(root, rel) {
  const decoded = decodeURIComponent(String(rel || ''));
  if (!decoded || decoded.includes('\0') || path.isAbsolute(decoded)) return null;
  const parts = decoded.split(/[/\\]+/).filter((p) => p && p !== '.' && p !== '..');
  const file = path.resolve(path.join(root, ...parts));
  const base = path.resolve(root);
  if (file !== base && !file.startsWith(base + path.sep)) return null;
  return file;
}

function handleKatex(req, res, url) {
  if (!KATEX_DIR) {
    sendJson(res, 404, { error: 'katex not available' });
    return;
  }
  const rel = url.pathname.replace(/^\/vendor\/katex\/?/, '');
  const file = safeJoin(KATEX_DIR, rel);
  if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    sendJson(res, 404, { error: 'not found' });
    return;
  }
  send(res, 200, fs.readFileSync(file), {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'public, max-age=3600',
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      send(res, 200, fs.readFileSync(INDEX), { 'Content-Type': 'text/html; charset=utf-8' });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      handleStatus(res);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/math-preview.js') {
      send(res, 200, fs.readFileSync(MATH_PREVIEW_JS), {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      return;
    }
    if (req.method === 'GET' && url.pathname.startsWith('/vendor/katex/')) {
      handleKatex(req, res, url);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/convert') {
      await handleConvert(req, res, url);
      return;
    }
    sendJson(res, 404, { error: 'not found' });
  } catch (err) {
    sendJson(res, 500, { error: err.message || String(err) });
  }
});

server.listen(PORT, HOST, () => {
  process.stderr.write(`xpandoc web-demo  http://${HOST}:${PORT}/\n`);
  process.stderr.write(`engine: ${PLUS}\n`);
});
