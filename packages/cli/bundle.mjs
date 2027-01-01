#!/usr/bin/env node
// pandoc-plus · packages/cli/bundle.mjs
// Source/Normalized bundles, media hashes, atomic publish, EPUB path scan.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  BUNDLE_MANIFEST_SCHEMA,
  DIAGNOSTICS_SCHEMA,
  EXIT,
  PROTOCOL_NAME,
  PROTOCOL_VERSION,
  atomicWriteFile,
  conversionError,
  inspectTextForForbiddenResources,
  listFilesRecursive,
  readZipInventory,
  sha256File,
} from '../conversion-contract/index.mjs';

function readLocalFileData(fd, entry) {
  const local = Buffer.alloc(30);
  const n = fs.readSync(fd, local, 0, 30, entry.localOffset);
  if (n < 30 || local.readUInt32LE(0) !== 0x04034b50) {
    return null;
  }
  const fnlen = local.readUInt16LE(26);
  const extraLen = local.readUInt16LE(28);
  const dataOff = entry.localOffset + 30 + fnlen + extraLen;
  const size = Number(entry.compressedSize) || 0;
  if (size <= 0) return Buffer.alloc(0);
  const buf = Buffer.alloc(size);
  const got = fs.readSync(fd, buf, 0, size, dataOff);
  return got === size ? buf : buf.subarray(0, got);
}

function inflateEntry(fd, entry) {
  const raw = readLocalFileData(fd, entry);
  if (!raw) return null;
  if (entry.method === 0) return raw;
  if (entry.method === 8) {
    try {
      return zlib.inflateRawSync(raw);
    } catch {
      return null;
    }
  }
  return null;
}

function isTextEpubName(name) {
  const n = String(name || '').toLowerCase();
  return n === 'mimetype'
    || /\.(x?html|css|xml|opf|ncx|svg|txt|js|json)$/i.test(n);
}

export function inspectEpubPackage(epubPath) {
  const inventory = readZipInventory(epubPath);
  if (!inventory.ok) {
    throw conversionError(EXIT.OUTPUT, {
      code: inventory.reasonCode || 'EPUB_INVALID',
      severity: 'error',
      stage: 'epub',
      action: 'refused',
      message: inventory.message || 'EPUB 不是有效 ZIP',
    });
  }
  const first = inventory.entries[0];
  if (!first || first.name !== 'mimetype' || first.localOffset !== 0 || first.method !== 0) {
    throw conversionError(EXIT.OUTPUT, {
      code: 'EPUB_MIMETYPE',
      severity: 'error',
      stage: 'epub',
      action: 'refused',
      message: 'EPUB 要求 mimetype 为第一个存储项且无压缩',
    });
  }

  const hits = [];
  for (const ent of inventory.entries) {
    if (ent.pathError) {
      hits.push({ code: 'EPUB_PATH', name: ent.name, detail: ent.pathError });
    }
    const nameHits = inspectTextForForbiddenResources(ent.name);
    for (const code of nameHits) hits.push({ code, name: ent.name });
  }

  const fd = fs.openSync(epubPath, 'r');
  try {
    for (const ent of inventory.entries) {
      if (ent.isDirectory || !isTextEpubName(ent.name)) continue;
      const data = inflateEntry(fd, ent);
      if (!data) continue;
      const text = data.toString('utf8');
      for (const code of inspectTextForForbiddenResources(text)) {
        hits.push({ code, name: ent.name });
      }
    }
  } finally {
    fs.closeSync(fd);
  }

  if (hits.length) {
    throw conversionError(EXIT.OUTPUT, {
      code: hits[0].code,
      severity: 'error',
      stage: 'epub',
      action: 'refused',
      message: `EPUB 含有禁止的资源路径或 URI（${hits[0].code} in ${hits[0].name}）`,
      hits,
    });
  }
  return { ok: true, entries: inventory.entryCount };
}

function replacePath(tmp, dest) {
  if (fs.existsSync(dest)) {
    const bak = `${dest}.bak-${process.pid}`;
    fs.renameSync(dest, bak);
    try {
      fs.renameSync(tmp, dest);
      fs.rmSync(bak, { recursive: true, force: true });
    } catch (err) {
      try { fs.renameSync(bak, dest); } catch { /* ignore */ }
      throw err;
    }
  } else {
    fs.renameSync(tmp, dest);
  }
}

/**
 * Copy produced output (and optional sidecars) via temp+rename.
 * On failure the previous dest file is left in place.
 */
export function publishAtomicOutput({
  producedPath,
  outputPath,
  inputPath,
  sidecars = [],
}) {
  const dest = path.resolve(outputPath);
  const input = path.resolve(inputPath);
  if (dest === input) {
    throw conversionError(EXIT.USAGE, {
      code: 'USAGE',
      message: '拒绝覆盖输入文件',
    });
  }
  const outDir = path.dirname(dest);
  fs.mkdirSync(outDir, { recursive: true });

  const pending = [];
  try {
    for (const sc of sidecars) {
      if (!sc.src || !fs.existsSync(sc.src)) continue;
      const scDest = path.resolve(outDir, sc.destRel);
      if (scDest === input) {
        throw conversionError(EXIT.USAGE, {
          code: 'USAGE',
          message: '拒绝覆盖输入文件',
        });
      }
      const tmp = `${scDest}.pandoc-plus.${process.pid}.tmp`;
      fs.rmSync(tmp, { recursive: true, force: true });
      const st = fs.statSync(sc.src);
      if (st.isDirectory()) fs.cpSync(sc.src, tmp, { recursive: true });
      else fs.copyFileSync(sc.src, tmp);
      pending.push({ tmp, dest: scDest, dir: st.isDirectory() });
    }

    const tmpOut = `${dest}.pandoc-plus.${process.pid}.tmp`;
    fs.copyFileSync(producedPath, tmpOut);
    pending.push({ tmp: tmpOut, dest, dir: false, main: true });

    const main = pending.filter((p) => p.main);
    const others = pending.filter((p) => !p.main);
    for (const p of others) replacePath(p.tmp, p.dest);
    for (const p of main) replacePath(p.tmp, p.dest);
  } catch (err) {
    for (const p of pending) {
      try { fs.rmSync(p.tmp, { recursive: true, force: true }); } catch { /* ignore */ }
    }
    if (err.exitCode) throw err;
    throw conversionError(EXIT.OUTPUT, {
      code: 'OUTPUT_WRITE_FAILED',
      severity: 'error',
      stage: 'output',
      action: 'refused',
      message: err.message,
    });
  }
}

export function collectMediaManifest(mediaDir, relPrefix = 'assets') {
  if (!mediaDir || !fs.existsSync(mediaDir)) return [];
  const files = listFilesRecursive(mediaDir).filter((rel) => {
    const low = rel.toLowerCase();
    return !/\.(odttf|ttf|otf|woff2?)$/.test(low) && !/(^|\/)fonts\//.test(low);
  });
  return files.map((rel) => ({
    path: `${relPrefix}/${rel}`.replace(/\\/g, '/'),
    sha256: sha256File(path.join(mediaDir, rel)),
  }));
}

function fileHashIfExists(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  return sha256File(filePath);
}

export function writeConversionBundle({
  jobDir,
  reportDir,
  engine,
  profile,
  input,
  files,
  media,
  diagnostics,
  stages,
}) {
  const diagnosticsDoc = {
    schema: DIAGNOSTICS_SCHEMA,
    ok: diagnostics.ok !== false,
    stages: stages || [],
    events: diagnostics.events || [],
  };
  const diagPath = path.join(jobDir, 'diagnostics.json');
  atomicWriteFile(diagPath, `${JSON.stringify(diagnosticsDoc, null, 2)}\n`);

  const named = {
    'source.json': files.sourceJson,
    'normalized.json': files.normalizedJson,
    'styles.css': files.stylesCss,
    'diagnostics.json': diagPath,
    'style-report.json': files.styleReport,
  };
  const fileHashes = {};
  for (const [name, p] of Object.entries(named)) {
    const hash = fileHashIfExists(p);
    if (hash) fileHashes[name] = { sha256: hash };
  }

  const manifest = {
    schema: BUNDLE_MANIFEST_SCHEMA,
    protocol: PROTOCOL_NAME,
    protocolVersion: PROTOCOL_VERSION,
    engine: {
      kind: engine.kind || 'wasm',
      sha256: engine.sha256 || null,
      runtime: engine.runtime || null,
      runtimeVersion: engine.runtimeVersion || null,
    },
    pipeline: {
      filterHash: engine.filterHash || null,
      profileHash: profile && profile.hash ? profile.hash : null,
      profileName: profile && profile.name ? profile.name : null,
      sourceSchema: PROTOCOL_VERSION,
    },
    input: {
      name: input.name,
      sha256: input.sha256,
    },
    files: fileHashes,
    media: media || [],
    retainSourceDebugData: Boolean(profile && profile.retainSourceDebugData),
  };
  const manifestPath = path.join(jobDir, 'bundle-manifest.json');
  atomicWriteFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  if (reportDir) {
    const destDir = reportDir.endsWith('.json')
      ? path.dirname(path.resolve(reportDir))
      : path.resolve(reportDir);
    fs.mkdirSync(destDir, { recursive: true });
    const copies = {
      'source.json': files.sourceJson,
      'normalized.json': files.normalizedJson,
      'styles.css': files.stylesCss,
      'diagnostics.json': diagPath,
      'manifest.json': manifestPath,
    };
    if (files.styleReport && fs.existsSync(files.styleReport)) {
      copies['style-report.json'] = files.styleReport;
    }
    for (const [name, src] of Object.entries(copies)) {
      if (!src || !fs.existsSync(src)) continue;
      const dest = reportDir.endsWith('.json') && name === 'diagnostics.json'
        ? path.resolve(reportDir)
        : path.join(destDir, name);
      atomicWriteFile(dest, src, { inputPath: input.path, fromFile: true });
    }
    if (files.mediaDir && fs.existsSync(files.mediaDir)) {
      const mediaDest = path.join(destDir, 'assets');
      fs.cpSync(files.mediaDir, mediaDest, { recursive: true });
    }
  }

  return { manifestPath, diagPath, manifest };
}
