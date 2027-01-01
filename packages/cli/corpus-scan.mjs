#!/usr/bin/env node
// pandoc-plus · packages/cli/corpus-scan.mjs
// Directory scan for batch convert. Does not follow symlinks. No network.

import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from '../conversion-contract/index.mjs';

/**
 * @returns {{ records: object[], queued: string[] }}
 */
export function scanCorpusDir(inputDir, { followSymlinks = false } = {}) {
  const records = [];
  const queued = [];
  const seenHash = new Map();
  const root = path.resolve(inputDir);

  function walk(dir) {
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      records.push({
        path: dir,
        action: 'skip',
        reason: 'unreadable',
        code: 'CORPUS_UNREADABLE',
        message: err.message,
      });
      return;
    }
    for (const ent of ents) {
      const p = path.join(dir, ent.name);
      let isLink = false;
      try {
        isLink = ent.isSymbolicLink() || fs.lstatSync(p).isSymbolicLink();
      } catch {
        records.push({ path: p, action: 'skip', reason: 'unreadable', code: 'CORPUS_UNREADABLE' });
        continue;
      }
      if (isLink && !followSymlinks) {
        records.push({
          path: p,
          action: 'skip',
          reason: 'symlink',
          code: 'CORPUS_SYMLINK_SKIPPED',
        });
        continue;
      }
      let st;
      try {
        st = followSymlinks ? fs.statSync(p) : fs.lstatSync(p);
      } catch (err) {
        records.push({
          path: p,
          action: 'skip',
          reason: 'unreadable',
          code: 'CORPUS_UNREADABLE',
          message: err.message,
        });
        continue;
      }
      if (st.isDirectory()) {
        walk(p);
        continue;
      }
      if (!st.isFile()) continue;
      if (ent.name.startsWith('~$')) {
        records.push({ path: p, action: 'skip', reason: 'lock-file', code: 'CORPUS_LOCKFILE' });
        continue;
      }
      if (!/\.docx$/i.test(ent.name)) continue;
      let hash;
      try {
        hash = sha256File(p);
      } catch (err) {
        records.push({
          path: p,
          action: 'skip',
          reason: 'unreadable',
          code: 'CORPUS_UNREADABLE',
          message: err.message,
        });
        continue;
      }
      if (seenHash.has(hash)) {
        records.push({
          path: p,
          action: 'skip',
          reason: 'duplicate',
          code: 'CORPUS_DUPLICATE',
          duplicateOf: seenHash.get(hash),
        });
        continue;
      }
      seenHash.set(hash, p);
      queued.push(p);
      records.push({ path: p, action: 'queued', sha256: hash });
    }
  }

  walk(root);
  return { records, queued, root };
}
