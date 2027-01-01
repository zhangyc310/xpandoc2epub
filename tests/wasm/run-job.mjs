import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { flattenDiagnostics, parseJsonBlobs } from './assert.mjs';

export function spawnTracked(ctx, command, args, opts = {}) {
  const record = { command, args: [...args], cwd: opts.cwd || ctx.root };
  ctx.spawned.push(record);
  const r = spawnSync(command, args, {
    cwd: opts.cwd || ctx.root,
    encoding: 'utf8',
    shell: false,
    timeout: opts.timeout ?? 120000,
    maxBuffer: opts.maxBuffer ?? 32 * 1024 * 1024,
    env: { ...process.env, ...(opts.env || {}) },
    input: opts.input,
  });
  record.status = r.status;
  record.error = r.error ? r.error.message : null;
  return r;
}

export function spawnPlus(ctx, args, opts = {}) {
  const script = path.join(ctx.root, 'packages', 'cli', 'pandoc-plus.mjs');
  return spawnTracked(ctx, process.execPath, [script, ...args], opts);
}

export function spawnWasmRun(ctx, guestArgs, opts = {}) {
  const script = path.join(ctx.root, 'packages', 'wasm-runner', 'pandoc-wasm-run.mjs');
  const runnerArgs = [];
  if (opts.wasm) {
    runnerArgs.push('--wasm', opts.wasm);
  }
  if (opts.jobDir) {
    runnerArgs.push('--dir', opts.jobDir);
  }
  if (opts.runnerArgs) runnerArgs.push(...opts.runnerArgs);
  runnerArgs.push('--', ...guestArgs);
  return spawnTracked(ctx, process.execPath, [script, ...runnerArgs], {
    ...opts,
    cwd: opts.cwd || opts.jobDir || ctx.root,
  });
}

export function spawnProbe(ctx) {
  const script = path.join(ctx.root, 'scripts', 'runtime-probe.mjs');
  return spawnTracked(ctx, process.execPath, [script, `--engine=${ctx.engineKind}`], {
    timeout: 180000,
  });
}

export function withJob(prefix, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function copyFilters(jobDir, root) {
  const src = path.join(root, 'filters');
  const dest = path.join(jobDir, 'filters');
  fs.cpSync(src, dest, { recursive: true });
  return dest;
}

export function writeFile(jobDir, rel, content) {
  const abs = path.join(jobDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (Buffer.isBuffer(content)) fs.writeFileSync(abs, content);
  else fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

export function readText(jobDir, rel) {
  return fs.readFileSync(path.join(jobDir, rel), 'utf8');
}

export function readJson(jobDir, rel) {
  return JSON.parse(readText(jobDir, rel));
}

export function exists(jobDir, rel) {
  return fs.existsSync(path.join(jobDir, rel));
}

export function decodeRun(r) {
  return {
    status: r.status,
    signal: r.signal || null,
    error: r.error ? r.error.message : null,
    stdout: String(r.stdout || ''),
    stderr: String(r.stderr || ''),
    timedOut: Boolean(r.error && r.error.code === 'ETIMEDOUT'),
  };
}

export function diagnosticsOf(stderr) {
  return flattenDiagnostics(parseJsonBlobs(stderr));
}

export function runLuaOnJson(ctx, ast, extraGuestArgs = []) {
  return withJob('xpandoc-lua-', (job) => {
    copyFilters(job, ctx.root);
    writeFile(job, 'in.json', `${JSON.stringify(ast)}\n`);
    const r = decodeRun(spawnWasmRun(ctx, [
      'in.json',
      '-f', 'json',
      '-t', 'json',
      '--lua-filter=filters/docx-style.lua',
      '-o', 'out.json',
      ...extraGuestArgs,
    ], { jobDir: job }));
    let outAst = null;
    if (exists(job, 'out.json')) {
      outAst = readJson(job, 'out.json');
    }
    return {
      ...r,
      ast: outAst,
      diagnostics: diagnosticsOf(r.stderr),
      jobHadOut: exists(job, 'out.json'),
    };
  });
}

export function runLuaOnMarkdown(ctx, markdown, extraGuestArgs = []) {
  return withJob('xpandoc-md-', (job) => {
    copyFilters(job, ctx.root);
    writeFile(job, 'in.md', markdown);
    const r = decodeRun(spawnWasmRun(ctx, [
      'in.md',
      '-t', 'json',
      '--lua-filter=filters/docx-style.lua',
      '-o', 'out.json',
      ...extraGuestArgs,
    ], { jobDir: job }));
    let outAst = null;
    if (exists(job, 'out.json')) {
      outAst = readJson(job, 'out.json');
    }
    return {
      ...r,
      ast: outAst,
      diagnostics: diagnosticsOf(r.stderr),
    };
  });
}

export function helloDocx(ctx) {
  return path.join(ctx.root, 'tests', 'fixtures', 'minimal', 'hello.docx');
}

export function findNativePatched(root) {
  const candidates = [
    process.env.PANDOC_PLUS_NATIVE,
    path.join(root, 'dist', 'pandoc-native'),
    path.join(
      root,
      'upstream/dist-newstyle/build/aarch64-osx/ghc-9.10.3/pandoc-cli-3.11/x/pandoc/noopt/build/pandoc/pandoc',
    ),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function runWasmCapture(ctx, docxPath, extraGuest = []) {
  return withJob('xpandoc-wcap-', (job) => {
    const srcName = 'input.docx';
    fs.copyFileSync(docxPath, path.join(job, srcName));
    const r = decodeRun(spawnWasmRun(ctx, [
      srcName,
      '-f', 'docx+docx_style_data',
      '-t', 'json',
      '-o', 'out.json',
      ...extraGuest,
    ], { jobDir: job, timeout: 120000 }));
    let ast = null;
    if (r.status === 0 && exists(job, 'out.json')) {
      ast = readJson(job, 'out.json');
    }
    return { ...r, ast };
  });
}

export function runNativeCapture(ctx, docxPath) {
  const bin = findNativePatched(ctx.root);
  if (!bin) {
    const err = new Error('native patched pandoc missing');
    err.code = 'NATIVE_MISSING';
    throw err;
  }
  const out = path.join(os.tmpdir(), `xpandoc-native-${process.pid}.json`);
  const r = spawnTracked(ctx, bin, [
    path.resolve(docxPath),
    '-f', 'docx+docx_style_data',
    '-t', 'json',
    '-o', out,
  ], { timeout: 60000 });
  let ast = null;
  if (r.status === 0 && fs.existsSync(out)) {
    ast = JSON.parse(fs.readFileSync(out, 'utf8'));
    fs.rmSync(out, { force: true });
  }
  return { ...decodeRun(r), ast, nativeBin: bin };
}

export function mdToJson(ctx, markdown) {
  return withJob('xpandoc-mdj-', (job) => {
    writeFile(job, 'in.md', markdown);
    const r = decodeRun(spawnWasmRun(ctx, ['in.md', '-t', 'json', '-o', 'out.json'], { jobDir: job }));
    return {
      ...r,
      ast: exists(job, 'out.json') ? readJson(job, 'out.json') : null,
    };
  });
}

export function listFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let ents;
    try {
      ents = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of ents) {
      const p = path.join(cur, ent.name);
      if (ent.isDirectory()) stack.push(p);
      else out.push(p);
    }
  }
  return out.sort();
}

export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

export function sha256Files(files, root = null) {
  const h = crypto.createHash('sha256');
  const sorted = [...files].sort();
  for (const f of sorted) {
    const name = root ? path.relative(root, f) : f;
    h.update(name);
    h.update('\0');
    h.update(fs.readFileSync(f));
    h.update('\0');
  }
  return h.digest('hex');
}

export function dirSnapshot(dir) {
  const files = listFilesRecursive(dir);
  const map = {};
  for (const f of files) {
    const rel = path.relative(dir, f);
    map[rel] = { size: fs.statSync(f).size, sha256: sha256File(f) };
  }
  return map;
}

export function zipStore(entries) {
  const chunks = [];
  const centrals = [];
  let offset = 0;
  const u16 = (n) => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(n, 0);
    return b;
  };
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n >>> 0, 0);
    return b;
  };
  const crc32 = (buf) => {
    let c = ~0;
    for (let i = 0; i < buf.length; i += 1) {
      c ^= buf[i];
      for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  for (const ent of entries) {
    const name = Buffer.from(ent.name, 'utf8');
    const data = Buffer.isBuffer(ent.data) ? ent.data : Buffer.from(ent.data);
    const crc = crc32(data);
    const stored = data.length;
    const usz = ent.uncompressedSize != null ? Number(ent.uncompressedSize) : stored;
    const csz = ent.compressedSize != null ? Number(ent.compressedSize) : stored;
    const local = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(csz >>> 0),
      u32(usz >>> 0),
      u16(name.length),
      u16(0),
      name,
      data,
    ]);
    chunks.push(local);
    const central = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x01, 0x02]),
      u16(20),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(csz >>> 0),
      u32(usz >>> 0),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    centrals.push(central);
    offset += local.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x05, 0x06]),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralBuf.length),
    u32(offset),
    u16(0),
  ]);
  return Buffer.concat([...chunks, centralBuf, end]);
}
