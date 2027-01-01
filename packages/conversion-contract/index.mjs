#!/usr/bin/env node
// pandoc-plus · packages/conversion-contract/index.mjs
// Shared protocol names, exit codes, wrapper argv, engine location.
// No network. Native pandoc on PATH is never a wasm fallback.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PROTOCOL_NAME = 'docx-style-source';
export const PROTOCOL_VERSION = '1.0';
export const PROTOCOL_MAJOR = 1;
export const EXTENSION_NAME = 'docx_style_data';
export const PROFILE_SCHEMA = 'pandoc-plus-profile/1';
export const REPORT_SCHEMA = 'pandoc-plus-test-report/1';
export const DIST_MANIFEST_SCHEMA = 'pandoc-plus-dist-manifest/1';
export const FILTER_ENTRY = 'filters/docx-style.lua';
/** GitHub pandoc-3.13-wasm.zip unpacked bytes. Has no docx_style_data. */
export const OFFICIAL_UNPATCHED_WASM_SHA256 =
  '6f4d43505a545fbfbe3ace4cd1204a7a5d5aea4a7a93c22f09056c0a9381bb4a';
export const DEFAULT_PROFILE_NAME = 'academic';
export const BUNDLE_MANIFEST_SCHEMA = 'pandoc-plus-bundle-manifest/1';
export const DIAGNOSTICS_SCHEMA = 'pandoc-plus-diagnostics/1';

export const EXIT = Object.freeze({
  OK: 0,
  USAGE: 2,
  ENGINE: 3,
  INPUT: 4,
  CONVERT: 5,
  OUTPUT: 6,
  BUDGET: 7,
  BATCH: 8,
});

/** Taskbook §12.1. Sizes are MiB (1024^2). Enforced from ZIP headers, not after inflate. */
export const SECURITY_BUDGET = Object.freeze({
  inputBytes: 100 * 1024 * 1024,
  uncompressedTotal: 512 * 1024 * 1024,
  singleXml: 64 * 1024 * 1024,
  maxEntries: 10000,
});

export const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
export const ZIP_MAGIC = Buffer.from([0x50, 0x4b]); // PK

/**
 * Inventory-only risk scan (no inflate). Fonts are never distributed;
 * OLE/chart/diagram parts are not silently turned into success OMML.
 */
export function scanDocxInventoryRisks(inventory) {
  const events = [];
  if (!inventory || !Array.isArray(inventory.entries)) return events;
  const seen = new Set();
  const add = (code, name, message, property) => {
    const key = `${code}:${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    events.push({
      code,
      severity: 'warning',
      stage: 'preflight',
      action: 'reported',
      property: property || null,
      sourcePart: name,
      message,
    });
  };
  for (const ent of inventory.entries) {
    const n = String(ent.normalized || ent.name || '').replace(/\\/g, '/');
    const low = n.toLowerCase();
    if (/(^|\/)word\/fonts\//.test(low) || /\.(odttf|ttf|otf|woff2?)$/.test(low)) {
      add('FONT_EMBED_SKIPPED', n, 'embedded font part is not copied into HTML/EPUB', 'font');
    }
    if (/(^|\/)word\/embeddings\//.test(low) || /oleobject/i.test(low)) {
      add('OLE_PART_PRESENT', n, 'embedded object inventoried; formula result is reported after reading', 'container');
      events[events.length - 1].severity = 'info';
    }
    if (/(^|\/)word\/charts\//.test(low)) {
      add('CHART_UNSUPPORTED', n, 'chart part is not converted to a figure tree', 'container');
    }
    if (/(^|\/)word\/diagrams\//.test(low)) {
      add('SMARTART_UNSUPPORTED', n, 'SmartArt/diagram part is not converted', 'container');
    }
  }
  return events;
}

const SIZE_MODES = new Set(['relative', 'absolute', 'off']);
const SCALE_PROFILES = new Set(['root-rem', 'container-em']);
const FIELD_PAGE_MODES = new Set(['reflow', 'preserve']);
const FORBIDDEN_META_KEYS = new Set([
  'docx-style-source',
  'docx_style_source',
  'docx-style-source.protocol',
  'docx-style-source.version',
  'docx-style-source.engine',
]);
const PIPELINE_OWNED_FLAGS = new Set([
  '-f', '--from', '-t', '--to', '-o', '--output',
  '--lua-filter', '--filter',
  '--extract-media', '--resource-path', '--css',
  '--math-method',
]);

export const ENGINE_KINDS = Object.freeze(['wasm', 'native']);

/** Aliases write the SAME internal fields as the canonical preserve flags. */
export const PRESERVE_FLAG_TO_FIELD = Object.freeze({
  '--preserve-font': 'preserveFont',
  '--docx-font': 'preserveFont',
  '--preserve-color': 'preserveColor',
  '--docx-color': 'preserveColor',
  '--preserve-font-size': 'preserveFontSize',
  '--docx-size': 'preserveFontSize',
  '--preserve-highlight': 'preserveHighlight',
});

export function repoRoot(startDir = path.dirname(fileURLToPath(import.meta.url))) {
  let dir = startDir;
  for (;;) {
    const marker = path.join(dir, FILTER_ENTRY);
    const pkg = path.join(dir, 'package.json');
    if (fs.existsSync(marker) && fs.existsSync(pkg)) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error('pandoc-plus repo root not found (need filters/docx-style.lua and package.json)');
    }
    dir = parent;
  }
}

export function distDir(root = repoRoot()) {
  return path.join(root, 'dist');
}

export function distManifestPath(root = repoRoot()) {
  return path.join(distDir(root), 'manifest.json');
}

export function defaultWasmPath(root = repoRoot()) {
  return path.join(distDir(root), 'pandoc.wasm');
}

export function readDistManifest(root = repoRoot()) {
  const p = distManifestPath(root);
  if (!fs.existsSync(p)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function which(cmd) {
  const pathSep = process.platform === 'win32' ? ';' : ':';
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  const dirs = (process.env.PATH || '').split(pathSep);
  for (const dir of dirs) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, cmd + ext);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {
        /* try next */
      }
    }
  }
  return null;
}

/** Host runtime pin for M0. Not a GHC-WASI pin. */
export const WASMTIME_PIN = Object.freeze({
  versionPrefix: 'wasmtime 48.0.1',
  preferredPaths: Object.freeze([
    '/opt/homebrew/opt/wasmtime/bin/wasmtime',
    '/opt/homebrew/bin/wasmtime',
  ]),
});

function isExecutableFile(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function wasmtimeVersionLine(bin) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', shell: false });
  if (r.status !== 0) return null;
  return String(r.stdout || r.stderr || '').trim().split('\n')[0] || null;
}

export function findWasmtime() {
  const envPath = process.env.PANDOC_PLUS_WASMTIME;
  const candidates = [
    envPath,
    ...WASMTIME_PIN.preferredPaths,
    which('wasmtime'),
  ].filter(Boolean);
  const seen = new Set();
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    if (!isExecutableFile(resolved)) continue;
    const line = wasmtimeVersionLine(resolved);
    if (line && line.startsWith(WASMTIME_PIN.versionPrefix)) {
      return resolved;
    }
  }
  return null;
}

/**
 * Spawn locked wasmtime. Runtime flags, then `--`, then wasm path, then guest argv.
 * Never searches PATH for `pandoc`.
 */
export function runPandocWasm({
  wasmPath,
  wasmtime,
  guestArgs = [],
  workDir = null,
  extraRuntimeFlags = [],
  stdio = 'inherit',
} = {}) {
  if (!wasmtime) {
    const err = new Error('wasmtime 未找到或版本不是锁定的 48.0.1');
    err.exitCode = EXIT.ENGINE;
    throw err;
  }
  if (!wasmPath || !fs.existsSync(wasmPath)) {
    const err = new Error(`缺少 pandoc.wasm: ${wasmPath || '(empty)'}`);
    err.exitCode = EXIT.ENGINE;
    throw err;
  }
  const runtimeFlags = [...extraRuntimeFlags];
  const absWork = workDir ? path.resolve(workDir) : null;
  if (absWork) {
    const hasDir = runtimeFlags.some((f) => f === '--dir' || f.startsWith('--dir='));
    if (!hasDir) {
      runtimeFlags.push(`--dir=${absWork}::.`);
    }
  }
  if (!runtimeFlags.some((f) => f === '--argv0' || f.startsWith('--argv0='))) {
    runtimeFlags.push('--argv0=pandoc');
  }
  const spawnArgs = ['run', ...runtimeFlags, '--', wasmPath, ...guestArgs];
  return spawnSync(wasmtime, spawnArgs, {
    cwd: absWork || process.cwd(),
    stdio,
    shell: false,
    encoding: stdio === 'inherit' ? undefined : 'utf8',
    env: process.env,
  });
}

export function writeStderrJson(obj) {
  process.stderr.write(`${JSON.stringify(obj, null, 2)}\n`);
}

export function locateWasmEngine({ wasm: explicitWasm, root } = {}) {
  const repo = root || repoRoot();
  const manifest = readDistManifest(repo);
  if (explicitWasm) {
    return {
      wasmPath: path.resolve(explicitWasm),
      manifest,
      source: 'flag',
    };
  }
  const fromManifest = manifest && typeof manifest.wasm === 'string' && manifest.wasm
    ? path.resolve(distDir(repo), manifest.wasm)
    : defaultWasmPath(repo);
  return {
    wasmPath: fromManifest,
    manifest,
    source: 'dist-manifest',
  };
}

export function handshakeDocxStyleData({
  engine = 'wasm',
  wasmPath,
  manifest,
} = {}) {
  if (engine !== 'wasm' && engine !== 'native') {
    return {
      ok: false,
      code: EXIT.USAGE,
      reasonCode: 'ENGINE_KIND_UNKNOWN',
      message: `未知引擎 ${engine}（允许 wasm|native）`,
    };
  }

  if (engine === 'native') {
    return {
      ok: false,
      code: EXIT.ENGINE,
      reasonCode: 'ENGINE_NATIVE_NOT_HANDSHAKED',
      message:
        'native pandoc 在 M0 仅供调试，且无法握手 docx_style_data；拒绝静默转换以免丢失样式',
    };
  }

  if (!wasmPath || !fs.existsSync(wasmPath)) {
    return {
      ok: false,
      code: EXIT.ENGINE,
      reasonCode: 'ENGINE_WASM_MISSING',
      message:
        'dist/pandoc.wasm 不存在。包装器不会在 PATH 上寻找 pandoc 作为替代。',
    };
  }

  const actual = sha256File(wasmPath);
  if (actual === OFFICIAL_UNPATCHED_WASM_SHA256) {
    return {
      ok: false,
      code: EXIT.ENGINE,
      reasonCode: 'ENGINE_CAPABILITY_MISSING',
      message:
        `引擎未声明 ${EXTENSION_NAME}；在不能握手时执行 preserve* 会静默丢掉源样式，已拒绝`,
    };
  }

  if (!manifest || !manifest.sha256) {
    return {
      ok: false,
      code: EXIT.ENGINE,
      reasonCode: 'ENGINE_MANIFEST_INCOMPLETE',
      message: 'dist/manifest.json 没有 SHA-256；拒绝运行未锁定引擎。',
    };
  }

  if (actual !== manifest.sha256) {
    return {
      ok: false,
      code: EXIT.ENGINE,
      reasonCode: 'ENGINE_HASH_MISMATCH',
      message: `WASM SHA-256 ${actual} 与 manifest ${manifest.sha256} 不一致`,
    };
  }

  const caps = manifest.extensions || manifest.capabilities || [];
  if (!caps.includes(EXTENSION_NAME)) {
    return {
      ok: false,
      code: EXIT.ENGINE,
      reasonCode: 'ENGINE_CAPABILITY_MISSING',
      message:
        `引擎未声明 ${EXTENSION_NAME}；在不能握手时执行 preserve* 会静默丢掉源样式，已拒绝`,
    };
  }

  return { ok: true, sha256: actual, wasmPath };
}

function usageError(message) {
  const err = new Error(message);
  err.exitCode = EXIT.USAGE;
  return err;
}

function flagName(arg) {
  const eq = arg.indexOf('=');
  return eq === -1 ? arg : arg.slice(0, eq);
}

function takeValue(argv, i, arg, name) {
  const eq = arg.indexOf('=');
  if (eq !== -1) {
    const value = arg.slice(eq + 1);
    if (value === '') {
      throw usageError(`${name} 缺少值`);
    }
    return { value, next: i + 1 };
  }
  const next = argv[i + 1];
  if (next == null || next.startsWith('-')) {
    throw usageError(`${name} 缺少值`);
  }
  return { value: next, next: i + 2 };
}

function takeOptionalBool(arg) {
  const eq = arg.indexOf('=');
  if (eq === -1) {
    return true;
  }
  const v = arg.slice(eq + 1);
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw usageError(`非法布尔值: ${arg}`);
}

const VALUED_FLAGS = Object.freeze({
  '--engine': 'engine',
  '--docx-size-mode': 'sizeMode',
  '--docx-scale-profile': 'scaleProfile',
  '--docx-base-size': 'baseSize',
  '--field-page-mode': 'fieldPageMode',
  '--profile': 'profile',
  '--report': 'report',
  '--wasm': 'wasm',
  '--output': 'output',
  '-o': 'output',
  '--from': 'from',
  '-f': 'from',
  '--to': 'to',
  '-t': 'to',
});

/**
 * Parse pandoc-plus argv (without node/script). Unknown flags → throw exitCode 2.
 * --docx-font/--docx-color/--docx-size set the same fields as preserve-*.
 */
export function parseWrapperArgs(argv) {
  const options = {
    engine: 'wasm',
    preserveFont: true,
    preserveColor: true,
    preserveFontSize: true,
    preserveHighlight: true,
    sizeMode: null,
    scaleProfile: null,
    baseSize: null,
    fieldPageMode: null,
    notePreview: false,
    profile: null,
    report: null,
    output: null,
    from: null,
    to: null,
    standalone: false,
    strict: false,
    wasm: null,
    help: false,
    version: false,
    input: null,
    passthrough: [],
    anyPreserve: true,
  };

  let i = 0;
  let afterDashDash = false;
  const positionals = [];

  while (i < argv.length) {
    const arg = argv[i];
    if (afterDashDash) {
      options.passthrough.push(arg);
      i += 1;
      continue;
    }
    if (arg === '--') {
      afterDashDash = true;
      i += 1;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      i += 1;
      continue;
    }
    if (arg === '--version' || arg === '-V') {
      options.version = true;
      i += 1;
      continue;
    }
    if (arg === '--strict') {
      options.strict = true;
      i += 1;
      continue;
    }
    if (arg === '-s' || arg === '--standalone') {
      options.standalone = true;
      i += 1;
      continue;
    }
    if (arg === '--note-preview' || arg === '--no-note-preview') {
      options.notePreview = arg === '--note-preview';
      i += 1;
      continue;
    }
    if (arg === '--no-preserve') {
      options.preserveFont = false;
      options.preserveColor = false;
      options.preserveFontSize = false;
      options.preserveHighlight = false;
      i += 1;
      continue;
    }

    const name = flagName(arg);
    if (PRESERVE_FLAG_TO_FIELD[name]) {
      const field = PRESERVE_FLAG_TO_FIELD[name];
      options[field] = takeOptionalBool(arg);
      i += 1;
      continue;
    }

    if (VALUED_FLAGS[name]) {
      const field = VALUED_FLAGS[name];
      const { value, next } = takeValue(argv, i, arg, name);
      if (field === 'engine' && value !== 'wasm' && value !== 'native') {
        throw usageError(`未知引擎: ${value}（允许 wasm|native）`);
      }
      options[field] = value;
      i = next;
      continue;
    }

    if (arg.startsWith('-')) {
      throw usageError(`未知参数: ${arg}`);
    }

    positionals.push(arg);
    i += 1;
  }

  if (positionals.length > 1) {
    throw usageError(`多余的位置参数: ${positionals.slice(1).join(' ')}`);
  }
  options.input = positionals[0] || null;
  options.anyPreserve = Boolean(
    options.preserveFont
      || options.preserveColor
      || options.preserveFontSize
      || options.preserveHighlight,
  );
  if (options.sizeMode && !SIZE_MODES.has(options.sizeMode)) {
    throw usageError(`非法 --docx-size-mode: ${options.sizeMode}（允许 relative|absolute|off）`);
  }
  if (options.scaleProfile && !SCALE_PROFILES.has(options.scaleProfile)) {
    throw usageError(`非法 --docx-scale-profile: ${options.scaleProfile}（允许 root-rem|container-em）`);
  }
  if (options.fieldPageMode && !FIELD_PAGE_MODES.has(options.fieldPageMode)) {
    throw usageError(`非法 --field-page-mode: ${options.fieldPageMode}（允许 reflow|preserve）`);
  }
  if (options.baseSize) {
    options.baseSize = normalizeBaseSize(options.baseSize);
  }
  return options;
}

export function normalizeBaseSize(value) {
  const raw = String(value).trim();
  if (raw === 'auto') return 'auto';
  const m = raw.match(/^(\d+(?:\.\d+)?)(pt|px|em|rem)?$/i);
  if (!m || Number(m[1]) <= 0) {
    throw usageError(`非法 --docx-base-size: ${value}`);
  }
  return raw;
}

export function emptyTestReport({ engine = 'wasm', planned = 0, extra = {} } = {}) {
  return {
    reportSchema: REPORT_SCHEMA,
    status: 'not-run',
    engine: {
      kind: engine,
      sha256: null,
      runtime: null,
      runtimeVersion: null,
    },
    pipeline: {
      upstreamCommit: null,
      patchSeriesHash: null,
      sourceSchema: PROTOCOL_VERSION,
      filterHash: null,
      profileHash: null,
    },
    summary: {
      planned,
      passed: 0,
      failed: 0,
      skipped: 0,
      notRun: planned,
    },
    corpus: {
      status: 'not-run',
      sourceFilesModified: null,
    },
    visualRendering: {
      status: 'not-evaluated',
      reason: 'This test plan does not run a browser or reading-system renderer.',
    },
    ...extra,
  };
}

export function conversionError(code, payload) {
  const body = typeof payload === 'string' ? { message: payload } : { ...payload };
  const err = new Error(body.message || body.code || 'conversion error');
  err.exitCode = code;
  err.payload = body;
  return err;
}

export function guestSafeBaseName(inputPath, fallbackExt = '.docx') {
  const base = path.basename(inputPath).replace(/[^A-Za-z0-9._\u4e00-\u9fff-]/g, '_') || 'input';
  return base.includes('.') ? base : `${base}${path.extname(inputPath) || fallbackExt}`;
}

export function composeDocxReaderFormat(from = 'docx') {
  const parts = String(from).split('+').filter(Boolean);
  const base = parts[0] || 'docx';
  const rest = parts.slice(1);
  const enabled = new Set(rest.filter((p) => p && !p.startsWith('-')));
  if (!enabled.has(EXTENSION_NAME)) {
    rest.push(EXTENSION_NAME);
  }
  return [base, ...rest].join('+');
}

export function readerBase(from) {
  return String(from || 'docx').split('+')[0].toLowerCase();
}

export function shouldPreflightDocx(options, inputPath) {
  const base = readerBase(options && options.from);
  if (base && base !== 'docx') return false;
  if (!inputPath) return false;
  return true;
}

export function looksLikeOle(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 8 && buf.subarray(0, 8).equals(OLE_MAGIC);
}

export function looksLikeZip(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b;
}

function isForbiddenResourceUrl(url) {
  const u = String(url || '').trim();
  if (!u) return null;
  if (/^file:/i.test(u)) return 'EPUB_FILE_URI';
  if (/^blob:/i.test(u)) return 'EPUB_BLOB_URI';
  if (/^[A-Za-z]:[\\/]/.test(u) || u.startsWith('\\\\')) return 'EPUB_HOST_PATH';
  if (/^\/(?:Users|home|tmp|var\/folders|private|opt)\//.test(u)) return 'EPUB_HOST_PATH';
  return null;
}

/** Flag file://, blob:, and host-absolute resource URLs (href/src/url()), not prose. */
export function inspectTextForForbiddenResources(text) {
  if (!text) return [];
  const hits = [];
  const seen = new Set();
  const add = (code) => {
    if (code && !seen.has(code)) {
      seen.add(code);
      hits.push(code);
    }
  };
  add(isForbiddenResourceUrl(text));
  const re = /(?:href|src|xlink:href)\s*=\s*["']([^"']+)["']|url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
  let m;
  while ((m = re.exec(text))) {
    add(isForbiddenResourceUrl(m[1] || m[2] || ''));
  }
  if (/file:\/\//i.test(text)) add('EPUB_FILE_URI');
  if (/(?:^|["'\s])blob:/i.test(text)) add('EPUB_BLOB_URI');
  return hits;
}

export function passthroughMetaKey(arg) {
  const raw = String(arg);
  const body = raw.startsWith('--metadata=')
    ? raw.slice('--metadata='.length)
    : raw.startsWith('-M') && raw.length > 2 && raw[2] !== ' ' && !raw.startsWith('-M-')
      ? raw.slice(2).replace(/^=/, '')
      : null;
  if (body == null) return null;
  const eq = body.indexOf('=');
  return (eq === -1 ? body : body.slice(0, eq)).trim();
}

export function assertPassthroughSafe(passthrough, { enhanced = false } = {}) {
  const args = passthrough || [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    const name = arg.startsWith('--') && arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg;
    if (enhanced && PIPELINE_OWNED_FLAGS.has(name)) {
      throw usageError(`增强流水线不允许覆盖内部参数: ${name}`);
    }
    let metaKey = null;
    if (name === '-M' || name === '--metadata') {
      const val = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : args[i + 1];
      if (val) metaKey = String(val).split('=')[0];
    } else {
      metaKey = passthroughMetaKey(arg);
    }
    if (metaKey && FORBIDDEN_META_KEYS.has(metaKey)) {
      throw usageError(`禁止用 metadata 冒充 Reader 协议字段: ${metaKey}`);
    }
  }
}

export function atomicWriteFile(destPath, data, { inputPath, fromFile = false } = {}) {
  const dest = path.resolve(destPath);
  if (inputPath && path.resolve(inputPath) === dest) {
    throw conversionError(EXIT.USAGE, {
      code: 'USAGE',
      message: '拒绝覆盖输入文件',
    });
  }
  const dir = path.dirname(dest);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(dest)}.${process.pid}.${Date.now()}.tmp`);
  try {
    if (fromFile) {
      fs.copyFileSync(data, tmp);
    } else if (typeof data === 'string' || Buffer.isBuffer(data)) {
      fs.writeFileSync(tmp, data);
    } else {
      fs.copyFileSync(data, tmp);
    }
    fs.renameSync(tmp, dest);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

export function sha256Tree(dir) {
  const files = [];
  function walk(current, rel) {
    let ents;
    try {
      ents = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      const nextRel = rel ? `${rel}/${ent.name}` : ent.name;
      const nextAbs = path.join(current, ent.name);
      if (ent.isDirectory()) walk(nextAbs, nextRel);
      else if (ent.isFile()) files.push(nextRel);
    }
  }
  walk(dir, '');
  files.sort();
  const hash = crypto.createHash('sha256');
  for (const rel of files) {
    hash.update(rel);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(dir, rel)));
  }
  return hash.digest('hex');
}

export function listFilesRecursive(dir) {
  const files = [];
  function walk(current, rel) {
    if (!fs.existsSync(current)) return;
    for (const ent of fs.readdirSync(current, { withFileTypes: true })) {
      const nextRel = rel ? `${rel}/${ent.name}` : ent.name;
      const nextAbs = path.join(current, ent.name);
      if (ent.isDirectory()) walk(nextAbs, nextRel);
      else if (ent.isFile()) files.push(nextRel);
    }
  }
  walk(dir, '');
  files.sort();
  return files;
}

function readExactFd(fd, length, position) {
  const buf = Buffer.alloc(length);
  let off = 0;
  while (off < length) {
    const n = fs.readSync(fd, buf, off, length - off, position + off);
    if (n === 0) {
      const err = new Error('截断的 ZIP');
      err.reasonCode = 'ZIP_TRUNCATED';
      throw err;
    }
    off += n;
  }
  return buf;
}

function parseZip64Extra(extra, needUncomp, needComp, needOffset) {
  let i = 0;
  let uncompressedSize = null;
  let compressedSize = null;
  let localOffset = null;
  while (i + 4 <= extra.length) {
    const id = extra.readUInt16LE(i);
    const sz = extra.readUInt16LE(i + 2);
    i += 4;
    if (i + sz > extra.length) break;
    const data = extra.subarray(i, i + sz);
    i += sz;
    if (id !== 0x0001) continue;
    let o = 0;
    if (needUncomp && o + 8 <= data.length) {
      uncompressedSize = Number(data.readBigUInt64LE(o));
      o += 8;
    }
    if (needComp && o + 8 <= data.length) {
      compressedSize = Number(data.readBigUInt64LE(o));
      o += 8;
    }
    if (needOffset && o + 8 <= data.length) {
      localOffset = Number(data.readBigUInt64LE(o));
    }
  }
  return { uncompressedSize, compressedSize, localOffset };
}

export function normalizeZipEntryName(name) {
  if (typeof name !== 'string' || name.includes('\0')) {
    return { error: 'nul', storedName: name };
  }
  const storedName = name;
  let n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || n.startsWith('//') || /^[A-Za-z]:/.test(n)) {
    return { error: 'absolute', storedName, display: name };
  }
  const parts = [];
  for (const seg of n.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      return { error: 'dotdot', storedName, display: name };
    }
    parts.push(seg);
  }
  const normalized = parts.join('/');
  return {
    error: null,
    storedName,
    normalized,
    key: normalized.normalize('NFC').toLowerCase(),
    isDirectory: name.endsWith('/') || name.endsWith('\\'),
  };
}

/**
 * Read ZIP central-directory headers only (no inflate). Used for preflight
 * so zip bombs are judged by declared uncompressed sizes.
 */
export function readZipInventory(filePath) {
  const st = fs.statSync(filePath);
  const fileSize = st.size;
  if (fileSize < 22) {
    return { ok: false, reasonCode: 'ZIP_INVALID', message: '不是有效的 ZIP（过短）' };
  }
  const fd = fs.openSync(filePath, 'r');
  try {
    const maxScan = Math.min(fileSize, 65535 + 22);
    const tail = readExactFd(fd, maxScan, fileSize - maxScan);
    let eocdRel = -1;
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
        const commentLen = tail.readUInt16LE(i + 20);
        if (i + 22 + commentLen === tail.length) {
          eocdRel = i;
          break;
        }
      }
    }
    if (eocdRel < 0) {
      return { ok: false, reasonCode: 'ZIP_TRUNCATED', message: '截断或损坏的 ZIP（找不到 EOCD）' };
    }
    const eocd = tail.subarray(eocdRel);
    let entryCount = eocd.readUInt16LE(10);
    let cdSize = eocd.readUInt32LE(12);
    let cdOffset = eocd.readUInt32LE(16);
    let zip64 = false;

    if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      zip64 = true;
      const locPos = fileSize - maxScan + eocdRel - 20;
      if (locPos < 0) {
        return { ok: false, reasonCode: 'ZIP_INVALID', message: 'ZIP64 定位符缺失' };
      }
      const loc = readExactFd(fd, 20, locPos);
      if (loc.readUInt32LE(0) !== 0x07064b50) {
        return { ok: false, reasonCode: 'ZIP_INVALID', message: 'ZIP64 定位符无效' };
      }
      const z64off = Number(loc.readBigUInt64LE(8));
      const z64 = readExactFd(fd, 56, z64off);
      if (z64.readUInt32LE(0) !== 0x06064b50) {
        return { ok: false, reasonCode: 'ZIP_INVALID', message: 'ZIP64 EOCD 无效' };
      }
      entryCount = Number(z64.readBigUInt64LE(32));
      cdSize = Number(z64.readBigUInt64LE(40));
      cdOffset = Number(z64.readBigUInt64LE(48));
    }

    if (!Number.isFinite(entryCount) || entryCount < 0) {
      return { ok: false, reasonCode: 'ZIP_INVALID', message: 'ZIP 条目数无效' };
    }
    if (entryCount > SECURITY_BUDGET.maxEntries) {
      return {
        ok: false,
        reasonCode: 'ZIP_ENTRY_BUDGET',
        budget: true,
        message: `ZIP 条目数 ${entryCount} 超过 ${SECURITY_BUDGET.maxEntries}`,
      };
    }
    if (cdOffset < 0 || cdSize < 0 || cdOffset + cdSize > fileSize) {
      return { ok: false, reasonCode: 'ZIP_TRUNCATED', message: 'ZIP 中央目录越界' };
    }

    const cd = cdSize === 0 ? Buffer.alloc(0) : readExactFd(fd, cdSize, cdOffset);
    const entries = [];
    let off = 0;
    for (let n = 0; n < entryCount; n += 1) {
      if (off + 46 > cd.length) {
        return { ok: false, reasonCode: 'ZIP_TRUNCATED', message: 'ZIP 中央目录截断' };
      }
      const sig = cd.readUInt32LE(off);
      if (sig !== 0x02014b50) {
        return { ok: false, reasonCode: 'ZIP_INVALID', message: 'ZIP 中央目录签名错误' };
      }
      const flags = cd.readUInt16LE(off + 8);
      const method = cd.readUInt16LE(off + 10);
      let compressedSize = cd.readUInt32LE(off + 20);
      let uncompressedSize = cd.readUInt32LE(off + 24);
      const fnlen = cd.readUInt16LE(off + 28);
      const extraLen = cd.readUInt16LE(off + 30);
      const commentLen = cd.readUInt16LE(off + 32);
      let localOffset = cd.readUInt32LE(off + 42);
      const hdrEnd = off + 46 + fnlen + extraLen + commentLen;
      if (hdrEnd > cd.length) {
        return { ok: false, reasonCode: 'ZIP_TRUNCATED', message: 'ZIP 中央目录条目截断' };
      }
      const name = cd.subarray(off + 46, off + 46 + fnlen).toString('utf8');
      const extra = cd.subarray(off + 46 + fnlen, off + 46 + fnlen + extraLen);
      const needU = uncompressedSize === 0xffffffff;
      const needC = compressedSize === 0xffffffff;
      const needO = localOffset === 0xffffffff;
      if (needU || needC || needO) {
        const z = parseZip64Extra(extra, needU, needC, needO);
        if (needU && z.uncompressedSize != null) uncompressedSize = z.uncompressedSize;
        if (needC && z.compressedSize != null) compressedSize = z.compressedSize;
        if (needO && z.localOffset != null) localOffset = z.localOffset;
      }
      const encrypted = (flags & 0x1) !== 0 || method === 99;
      const pathInfo = normalizeZipEntryName(name);
      entries.push({
        name,
        storedName: name,
        normalized: pathInfo.normalized || null,
        key: pathInfo.key || null,
        pathError: pathInfo.error,
        isDirectory: Boolean(pathInfo.isDirectory),
        flags,
        method,
        compressedSize,
        uncompressedSize,
        localOffset,
        encrypted,
      });
      off = hdrEnd;
    }

    return {
      ok: true,
      zip64,
      entryCount: entries.length,
      entries,
      fileSize,
    };
  } catch (err) {
    return {
      ok: false,
      reasonCode: err.reasonCode || 'ZIP_INVALID',
      message: err.message || 'ZIP 解析失败',
    };
  } finally {
    fs.closeSync(fd);
  }
}

export function isXmlZipName(name) {
  const n = String(name || '').replace(/\\/g, '/').toLowerCase();
  return n.endsWith('.xml') || n.endsWith('.rels');
}

export function isEncryptedOoxmlName(name) {
  const n = String(name || '').replace(/\\/g, '/').toLowerCase();
  const base = n.split('/').pop();
  return base === 'encryptioninfo' || base === 'encryptedpackage' || n === 'encryptioninfo' || n === 'encryptedpackage';
}

export function isOoxmlMarkerName(name) {
  const n = String(name || '').replace(/\\/g, '/').toLowerCase();
  return n === '[content_types].xml' || n === 'word/document.xml';
}

function stripYamlComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === "'" && !inDouble) inSingle = !inSingle;
    else if (c === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (c === '#' && !inSingle && !inDouble) return line.slice(0, i).trimEnd();
  }
  return line;
}

function parseYamlScalar(raw) {
  const v = String(raw).trim();
  if (v === '' || v === '~' || v === 'null') return null;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  if (/^-?\d+$/.test(v)) return Number(v);
  if (/^-?\d+\.\d+$/.test(v)) return Number(v);
  return v;
}

/** Indent-based subset covering appendix C profiles (maps, scalars, comments). */
export function parseSimpleYaml(text) {
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  const root = {};
  const stack = [{ indent: -1, obj: root }];
  for (let lineNo = 0; lineNo < lines.length; lineNo += 1) {
    const original = lines[lineNo];
    if (original.includes('\t')) {
      throw conversionError(EXIT.USAGE, {
        code: 'PROFILE_YAML',
        message: `profile YAML 第 ${lineNo + 1} 行含有 Tab`,
      });
    }
    const stripped = stripYamlComment(original);
    if (!stripped.trim()) continue;
    if (/^\s*- /.test(stripped)) {
      throw conversionError(EXIT.USAGE, {
        code: 'PROFILE_YAML',
        message: `profile YAML 第 ${lineNo + 1} 行：本解析器不支持列表`,
      });
    }
    const indent = stripped.match(/^ */)[0].length;
    const body = stripped.trim();
    const m = body.match(/^([^:]+):(.*)$/);
    if (!m) {
      throw conversionError(EXIT.USAGE, {
        code: 'PROFILE_YAML',
        message: `profile YAML 第 ${lineNo + 1} 行无法解析: ${body}`,
      });
    }
    const key = m[1].trim();
    const rest = m[2].trim();
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (!parent || typeof parent.obj !== 'object' || Array.isArray(parent.obj)) {
      throw conversionError(EXIT.USAGE, {
        code: 'PROFILE_YAML',
        message: `profile YAML 第 ${lineNo + 1} 行缩进无效`,
      });
    }
    if (Object.prototype.hasOwnProperty.call(parent.obj, key)) {
      throw conversionError(EXIT.USAGE, {
        code: 'PROFILE_YAML',
        message: `profile YAML 重复字段: ${key}`,
      });
    }
    if (rest === '') {
      const child = {};
      parent.obj[key] = child;
      stack.push({ indent, obj: child });
    } else {
      parent.obj[key] = parseYamlScalar(rest);
    }
  }
  return root;
}

const PROFILE_ENUMS = {
  'style.font': ['source', 'reader'],
  'style.color': ['source', 'reader'],
  'style.size.mode': ['relative', 'absolute', 'off'],
  'style.size.scaleProfile': ['root-rem', 'container-em'],
  'style.theme': ['resolve', 'ignore'],
  'style.highlight': ['preserve', 'drop'],
  'style.shading': ['solid-only', 'drop'],
  'output.family': ['html', 'epub', 'html-epub'],
  'output.math': ['mathml'],
  'output.css': ['classes'],
  'output.fieldPageMode': ['reflow', 'preserve'],
  'fields.pageMode': ['reflow', 'preserve'],
  'conversion.revisionMode': ['accept', 'reject', 'all'],
};

const PROFILE_ALLOW = {
  schema: true,
  name: true,
  capture: { enabled: true },
  style: {
    font: true,
    color: true,
    size: {
      enabled: true,
      mode: true,
      scaleProfile: true,
      base: true,
      fallbackPt: true,
    },
    theme: true,
    highlight: true,
    shading: true,
  },
  output: {
    family: true,
    math: true,
    css: true,
    fieldPageMode: true,
    retainSourceDebugData: true,
  },
  fields: {
    pageMode: true,
  },
  conversion: {
    revisionMode: true,
    strict: true,
  },
  security: {
    network: true,
    embedFonts: true,
    sourceReadOnly: true,
  },
};

function collectUnknownKeys(obj, allow, prefix, out) {
  if (obj == null || typeof obj !== 'object' || Array.isArray(obj)) return;
  for (const key of Object.keys(obj)) {
    const pathKey = prefix ? `${prefix}.${key}` : key;
    if (!allow || allow[key] !== true && typeof allow[key] !== 'object') {
      out.push(pathKey);
      continue;
    }
    if (typeof allow[key] === 'object') {
      collectUnknownKeys(obj[key], allow[key], pathKey, out);
    }
  }
}

export function validateProfile(data) {
  const errors = [];
  if (!data || typeof data !== 'object') {
    return ['profile 不是对象'];
  }
  if (data.schema !== PROFILE_SCHEMA) {
    errors.push(`schema 必须是 ${PROFILE_SCHEMA}`);
  }
  if (typeof data.name !== 'string' || data.name.length < 1) {
    errors.push('缺少 name');
  }
  const unknown = [];
  collectUnknownKeys(data, PROFILE_ALLOW, '', unknown);
  for (const u of unknown) errors.push(`未知字段 ${u}`);
  for (const [pathKey, allowed] of Object.entries(PROFILE_ENUMS)) {
    const val = pathKey.split('.').reduce((acc, k) => (acc == null ? acc : acc[k]), data);
    if (val != null && !allowed.includes(val)) {
      errors.push(`${pathKey} 非法: ${val}`);
    }
  }
  const fallback = data.style && data.style.size && data.style.size.fallbackPt;
  if (fallback != null && !(typeof fallback === 'number' && fallback > 0)) {
    errors.push('style.size.fallbackPt 必须为正数');
  }
  const base = data.style && data.style.size && data.style.size.base;
  if (base != null && base !== 'auto' && typeof base !== 'number' && typeof base !== 'string') {
    errors.push('style.size.base 非法');
  }
  if (typeof base === 'number' && base <= 0) errors.push('style.size.base 必须为正数');
  if (typeof base === 'string' && base !== 'auto') {
    try {
      normalizeBaseSize(base);
    } catch (err) {
      errors.push(err.message);
    }
  }
  if (data.security) {
    if (data.security.network != null && data.security.network !== 'deny') {
      errors.push('security.network 必须为 deny');
    }
    if (data.security.sourceReadOnly != null && data.security.sourceReadOnly !== true) {
      errors.push('security.sourceReadOnly 必须为 true');
    }
  }
  return errors;
}

export function resolveProfilePath(root, name) {
  const chosen = name || DEFAULT_PROFILE_NAME;
  if (chosen.endsWith('.yaml') || chosen.endsWith('.yml') || chosen.includes('/') || chosen.includes('\\')) {
    return path.resolve(chosen);
  }
  return path.join(root, 'profiles', `${chosen}.yaml`);
}

export function loadProfile(root, name) {
  const filePath = resolveProfilePath(root, name);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw conversionError(EXIT.USAGE, {
      code: 'USAGE',
      message: `找不到 profile: ${name || DEFAULT_PROFILE_NAME}`,
    });
  }
  const data = parseSimpleYaml(fs.readFileSync(filePath, 'utf8'));
  const errors = validateProfile(data);
  if (errors.length) {
    throw conversionError(EXIT.USAGE, {
      code: 'USAGE',
      message: `profile 无效: ${errors.join('; ')}`,
    });
  }
  return {
    path: filePath,
    data,
    hash: sha256File(filePath),
    name: data.name,
  };
}

export function mergeCliAndProfile(options, profileData) {
  const p = profileData || {};
  const style = p.style || {};
  const size = style.size || {};
  const output = p.output || {};
  const fields = p.fields || {};
  const conversion = p.conversion || {};
  return {
    profileName: p.name || DEFAULT_PROFILE_NAME,
    preserveFont: Boolean(options.preserveFont),
    preserveColor: Boolean(options.preserveColor),
    preserveFontSize: Boolean(options.preserveFontSize),
    preserveHighlight: Boolean(options.preserveHighlight),
    sizeMode: options.sizeMode || (size.enabled === false ? 'off' : (size.mode || 'relative')),
    scaleProfile: options.scaleProfile || size.scaleProfile || 'root-rem',
    baseSize: options.baseSize || (size.base == null ? 'auto' : String(size.base)),
    fallbackPt: size.fallbackPt == null ? 12 : size.fallbackPt,
    fontPolicy: style.font || 'source',
    colorPolicy: style.color || 'source',
    theme: style.theme || 'resolve',
    highlightPolicy: style.highlight || 'preserve',
    shading: style.shading || 'solid-only',
    targetFamily: output.family || 'html-epub',
    math: output.math || 'mathml',
    cssMode: output.css || 'classes',
    fieldPageMode: options.fieldPageMode || fields.pageMode || output.fieldPageMode || 'reflow',
    retainSourceDebugData: output.retainSourceDebugData === true,
    strict: Boolean(options.strict) || conversion.strict === true,
    revisionMode: conversion.revisionMode || 'accept',
  };
}

export function buildFilterMetadataArgs(config) {
  const pairs = [
    ['docx-preserve-font', config.preserveFont ? 'true' : 'false'],
    ['docx-preserve-color', config.preserveColor ? 'true' : 'false'],
    ['docx-preserve-size', config.preserveFontSize ? 'true' : 'false'],
    ['docx-preserve-font-size', config.preserveFontSize ? 'true' : 'false'],
    ['docx-preserve-highlight', config.preserveHighlight ? 'true' : 'false'],
    ['docx-size-mode', config.sizeMode],
    ['docx-scale-profile', config.scaleProfile],
    ['docx-base-size', config.baseSize],
    ['docx-fallback-pt', String(config.fallbackPt)],
    ['docx-font-policy', config.fontPolicy],
    ['docx-color-policy', config.colorPolicy],
    ['docx-theme', config.theme],
    ['docx-highlight', config.highlightPolicy],
    ['docx-shading', config.shading],
    ['docx-target-family', config.targetFamily],
    ['docx-style-css', 'styles.css'],
    ['docx-style-report', 'style-report.json'],
    ['docx-strict', config.strict ? 'true' : 'false'],
    ['docx-revision-mode', config.revisionMode],
    ['docx-retain-source-debug', config.retainSourceDebugData ? 'true' : 'false'],
    ['docx-field-page-mode', config.fieldPageMode || 'reflow'],
  ];
  if (config.inputFilename) {
    pairs.push(['docx-input-filename', String(config.inputFilename)]);
  }
  const args = [];
  for (const [k, v] of pairs) {
    args.push('-M', `${k}=${v}`);
  }
  return args;
}

function inlinesToText(inlines) {
  if (!Array.isArray(inlines)) return '';
  let s = '';
  for (const n of inlines) {
    if (!n || typeof n !== 'object') continue;
    if (n.t === 'Str') s += n.c;
    else if (n.t === 'Space' || n.t === 'SoftBreak') s += ' ';
    else if (n.t === 'LineBreak') s += '\n';
    else if (n.t === 'RawInline' && Array.isArray(n.c)) s += n.c[1] || '';
    else if (n.t === 'Code' && Array.isArray(n.c)) s += n.c[1] || '';
    else if (n.t === 'Math' && Array.isArray(n.c)) s += n.c[1] || '';
    else if (n.t === 'Span' || n.t === 'Emph' || n.t === 'Strong' || n.t === 'Quoted') {
      const inner = Array.isArray(n.c) && Array.isArray(n.c[n.c.length - 1]) ? n.c[n.c.length - 1] : n.c;
      s += inlinesToText(inner);
    } else if (Array.isArray(n.c)) s += inlinesToText(flattenPandocC(n.c));
  }
  return s;
}

function flattenPandocC(c) {
  if (!Array.isArray(c)) return [];
  const out = [];
  for (const x of c) {
    if (Array.isArray(x) && x.length && x[0] && typeof x[0] === 'object' && x[0].t) {
      out.push(...x);
    } else if (x && typeof x === 'object' && x.t) {
      out.push(x);
    }
  }
  return out;
}

function blocksToText(blocks) {
  if (!Array.isArray(blocks)) return '';
  const parts = [];
  for (const n of blocks) {
    if (!n || typeof n !== 'object') continue;
    if (n.t === 'RawBlock' && Array.isArray(n.c)) parts.push(n.c[1] || '');
    else if (n.t === 'CodeBlock' && Array.isArray(n.c)) parts.push(n.c[1] || '');
    else if (n.t === 'Para' || n.t === 'Plain') parts.push(inlinesToText(n.c));
    else if (Array.isArray(n.c)) parts.push(blocksToText(flattenPandocC(n.c)));
  }
  return parts.join('\n');
}

export function metaNodeToText(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (typeof node !== 'object') return String(node);
  if (node.t === 'MetaString') return String(node.c ?? '');
  if (node.t === 'MetaBool' || node.t === 'MetaInlines') {
    return node.t === 'MetaBool' ? '' : inlinesToText(node.c);
  }
  if (node.t === 'MetaBlocks') return blocksToText(node.c);
  if (node.t === 'MetaList') return (node.c || []).map(metaNodeToText).join('\n');
  if (node.t === 'MetaMap') {
    const map = node.c || {};
    return Object.keys(map).map((k) => metaNodeToText(map[k])).join('\n');
  }
  return '';
}

function looksLikeCssText(s) {
  const t = String(s || '').trim();
  if (t.length < 4) return false;
  if (/^[\w./-]+\.css$/i.test(t)) return false;
  return /<style/i.test(t) || /\{[\s\S]{0,400}[a-zA-Z-]+\s*:/.test(t);
}

function extractStyleTags(html) {
  const out = [];
  const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = re.exec(html))) {
    const body = String(m[1] || '').trim();
    if (body) out.push(body);
  }
  return out;
}

const CSS_META_KEYS = [
  'docx-style-css-text',
  'docx-generated-css',
  'docx-css',
  'docx-stylesheet',
  'generated-css',
];

/**
 * If Lua left CSS only in Meta, pull it out so stage C can use --css=styles.css.
 * Returns { css, ast } with style tags removed from header-includes when extracted.
 */
export function extractCssFromPandocJson(ast) {
  const clone = JSON.parse(JSON.stringify(ast || {}));
  const meta = clone.meta || {};
  const chunks = [];

  for (const key of CSS_META_KEYS) {
    if (meta[key] == null) continue;
    const text = metaNodeToText(meta[key]);
    if (looksLikeCssText(text)) {
      const tagged = extractStyleTags(text);
      chunks.push(tagged.length ? tagged.join('\n') : text.replace(/<\/?style\b[^>]*>/gi, '').trim());
      delete meta[key];
    }
  }

  if (meta.css) {
    const text = metaNodeToText(meta.css);
    if (looksLikeCssText(text)) {
      const tagged = extractStyleTags(text);
      chunks.push(tagged.length ? tagged.join('\n') : text.replace(/<\/?style\b[^>]*>/gi, '').trim());
      delete meta.css;
    }
  }

  for (const key of ['header-includes', 'include-before', 'include-after']) {
    if (meta[key] == null) continue;
    const text = metaNodeToText(meta[key]);
    const styles = extractStyleTags(text);
    if (styles.length) {
      chunks.push(...styles);
      meta[key] = stripStyleTagsFromMeta(meta[key]);
      if (metaNodeToText(meta[key]).trim() === '') delete meta[key];
    }
  }

  clone.meta = meta;
  const css = chunks.filter(Boolean).join('\n\n');
  return { css, ast: clone };
}

function stripStyleTagsFromMeta(node) {
  if (!node || typeof node !== 'object') return node;
  if (node.t === 'RawBlock' && Array.isArray(node.c)) {
    const fmt = node.c[0];
    const text = String(node.c[1] || '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').trim();
    return { t: 'RawBlock', c: [fmt, text] };
  }
  if (node.t === 'MetaBlocks' && Array.isArray(node.c)) {
    const next = node.c.map(stripStyleTagsFromMeta).filter((b) => {
      if (b && b.t === 'RawBlock' && Array.isArray(b.c) && !String(b.c[1] || '').trim()) return false;
      return true;
    });
    return { t: 'MetaBlocks', c: next };
  }
  if (node.t === 'MetaList' && Array.isArray(node.c)) {
    return { t: 'MetaList', c: node.c.map(stripStyleTagsFromMeta) };
  }
  if (node.t === 'MetaString') {
    return { t: 'MetaString', c: String(node.c || '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '') };
  }
  return node;
}

function isPandocAttr(x) {
  return Array.isArray(x)
    && x.length === 3
    && typeof x[0] === 'string'
    && Array.isArray(x[1])
    && x[1].every((c) => typeof c === 'string')
    && Array.isArray(x[2])
    && x[2].every((kv) => Array.isArray(kv) && kv.length >= 2 && typeof kv[0] === 'string');
}

function scrubPandocAttr(attr) {
  const [id, classes, kvs] = attr;
  return [
    id,
    classes.filter((c) => c !== 'docx-source-run'),
    kvs.filter(([k]) => !String(k).startsWith('data-docx-')),
  ];
}

function walkStripDebug(node) {
  if (isPandocAttr(node)) return scrubPandocAttr(node);
  if (Array.isArray(node)) return node.map(walkStripDebug);
  if (node && typeof node === 'object') {
    if (node.t === 'RawBlock' && Array.isArray(node.c)) {
      const body = String(node.c[1] || '');
      if (/docx-style-source|docx-style-graph|docx-style-debug/i.test(body)) {
        return { t: 'Null', c: [] };
      }
    }
    const out = {};
    for (const [k, v] of Object.entries(node)) out[k] = walkStripDebug(v);
    return out;
  }
  return node;
}

function keepProtocolMeta(node) {
  if (!node || typeof node !== 'object') return node;
  if (node.t === 'MetaMap') {
    const src = node.c || {};
    const kept = {};
    for (const key of ['protocol', 'version', 'engine', 'name', 'schema']) {
      if (src[key] != null) kept[key] = src[key];
    }
    return { t: 'MetaMap', c: kept };
  }
  return node;
}

/** Drop style-graph debug from the AST used for production HTML/EPUB. */
export function stripSourceDebugFromPandocJson(ast) {
  const clone = JSON.parse(JSON.stringify(ast || {}));
  const meta = { ...(clone.meta || {}) };
  for (const key of ['docx-style-source', 'docx_style_source']) {
    if (meta[key]) meta[key] = keepProtocolMeta(meta[key]);
  }
  for (const key of Object.keys(meta)) {
    if (/debug|style-graph|styleGraph|provenance|docx-contexts|docx-styles|docx-style-report/i.test(key)) {
      delete meta[key];
    }
  }
  clone.meta = meta;
  if (clone.blocks) clone.blocks = walkStripDebug(clone.blocks);
  return clone;
}

export function collectPandocImageSrcs(ast) {
  const srcs = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.t === 'Image' && Array.isArray(n.c)) {
      const dest = n.c[2];
      if (Array.isArray(dest) && dest[0]) srcs.push(String(dest[0]));
      else if (typeof dest === 'string') srcs.push(dest);
    }
    if (Array.isArray(n)) n.forEach(walk);
    else Object.values(n).forEach(walk);
  };
  walk(ast);
  return srcs;
}

export function missingMediaFiles(ast, rootDir) {
  const missing = [];
  for (const src of collectPandocImageSrcs(ast)) {
    if (!src || /^(https?:|data:|mailto:)/i.test(src)) continue;
    const rel = src.replace(/^\.?\//, '');
    const abs = path.resolve(rootDir, rel);
    if (!fs.existsSync(abs)) missing.push(src);
  }
  return missing;
}

export function pandocMetaHasTitle(ast) {
  const meta = ast && ast.meta;
  if (!meta || meta.title == null) return false;
  const text = metaNodeToText(meta.title).trim();
  return text.length > 0;
}

