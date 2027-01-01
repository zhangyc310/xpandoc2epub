#!/usr/bin/env node
// pandoc-plus · packages/cli/preflight.mjs
// ZIP/OOXML checks from central-directory headers. Does not inflate entries
// or modify the source file.

import fs from 'node:fs';
import zlib from 'node:zlib';
import {
  EXIT,
  SECURITY_BUDGET,
  isEncryptedOoxmlName,
  isOoxmlMarkerName,
  isXmlZipName,
  looksLikeOle,
  looksLikeZip,
  readZipInventory,
  sha256File,
  shouldPreflightDocx,
} from '../conversion-contract/index.mjs';

function payload(code, message, extra = {}) {
  return {
    code,
    severity: 'error',
    stage: 'preflight',
    action: 'refused',
    message,
    ...extra,
  };
}

function peekZipEntryText(filePath, entry, maxBytes = 4096) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const local = Buffer.alloc(30);
    const n = fs.readSync(fd, local, 0, 30, entry.localOffset);
    if (n < 30 || local.readUInt32LE(0) !== 0x04034b50) return null;
    const fnlen = local.readUInt16LE(26);
    const extraLen = local.readUInt16LE(28);
    const dataOff = entry.localOffset + 30 + fnlen + extraLen;
    const size = Math.min(Number(entry.compressedSize) || 0, maxBytes * 4);
    if (size <= 0) return '';
    const buf = Buffer.alloc(size);
    const got = fs.readSync(fd, buf, 0, size, dataOff);
    const raw = buf.subarray(0, got);
    let out = raw;
    if (entry.method === 8) {
      try {
        out = zlib.inflateRawSync(raw);
      } catch {
        return null;
      }
    } else if (entry.method !== 0) {
      return null;
    }
    return out.subarray(0, Math.min(out.length, maxBytes)).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function readPrefix(filePath, n) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(n);
    const got = fs.readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, got);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * @returns {{ ok: true, inventory, inputBytes, inputSha256 } | { ok: false, exitCode, payload }}
 */
export function preflightDocx(inputPath, { from } = {}) {
  if (!shouldPreflightDocx({ from }, inputPath)) {
    return { ok: true, skipped: true };
  }

  let st;
  try {
    st = fs.statSync(inputPath);
  } catch {
    return {
      ok: false,
      exitCode: EXIT.INPUT,
      payload: payload('INPUT_MISSING', `输入不可读: ${inputPath}`),
    };
  }
  if (!st.isFile()) {
    return {
      ok: false,
      exitCode: EXIT.INPUT,
      payload: payload('INPUT_MISSING', `输入不可读: ${inputPath}`),
    };
  }

  const inputBytes = st.size;
  if (inputBytes > SECURITY_BUDGET.inputBytes) {
    return {
      ok: false,
      exitCode: EXIT.BUDGET,
      payload: payload(
        'INPUT_SIZE_BUDGET',
        `输入 ${inputBytes} 字节超过 ${SECURITY_BUDGET.inputBytes}（100MiB）`,
        { inputBytes, limit: SECURITY_BUDGET.inputBytes },
      ),
    };
  }

  const prefix = readPrefix(inputPath, 8);
  if (looksLikeOle(prefix)) {
    return {
      ok: false,
      exitCode: EXIT.INPUT,
      payload: payload('INPUT_OLE', '输入是 OLE 复合文档（旧 .doc / 嵌入对象容器），不是 OOXML ZIP'),
    };
  }
  if (!looksLikeZip(prefix)) {
    return {
      ok: false,
      exitCode: EXIT.INPUT,
      payload: payload('INPUT_NOT_ZIP', '输入不是 ZIP/OOXML（缺少 PK 签名）'),
    };
  }

  const inventory = readZipInventory(inputPath);
  if (!inventory.ok) {
    const budget = inventory.budget || inventory.reasonCode === 'ZIP_ENTRY_BUDGET';
    return {
      ok: false,
      exitCode: budget ? EXIT.BUDGET : EXIT.INPUT,
      payload: payload(inventory.reasonCode || 'ZIP_INVALID', inventory.message || 'ZIP 预检失败'),
    };
  }

  const seen = new Map();
  let totalUncompressed = 0;
  let encrypted = false;
  let hasOoxmlMarker = false;
  const pathHits = [];

  for (const ent of inventory.entries) {
    if (ent.pathError === 'dotdot') {
      pathHits.push({ code: 'ZIP_PATH_TRAVERSAL', name: ent.name });
    } else if (ent.pathError === 'absolute') {
      pathHits.push({ code: 'ZIP_ABSOLUTE_PATH', name: ent.name });
    } else if (ent.pathError === 'nul') {
      pathHits.push({ code: 'ZIP_NUL_NAME', name: ent.name });
    }

    if (ent.encrypted || isEncryptedOoxmlName(ent.name)) encrypted = true;
    if (isOoxmlMarkerName(ent.name)) hasOoxmlMarker = true;

    if (!ent.isDirectory) {
      const usz = Number(ent.uncompressedSize) || 0;
      totalUncompressed += usz;
      if (isXmlZipName(ent.name) && usz > SECURITY_BUDGET.singleXml) {
        return {
          ok: false,
          exitCode: EXIT.BUDGET,
          payload: payload(
            'XML_SIZE_BUDGET',
            `XML 条目 ${ent.name} 未压缩大小 ${usz} 超过 ${SECURITY_BUDGET.singleXml}（64MiB）`,
            { name: ent.name, uncompressedSize: usz, limit: SECURITY_BUDGET.singleXml },
          ),
        };
      }
    }

    if (ent.key) {
      if (seen.has(ent.key)) {
        return {
          ok: false,
          exitCode: EXIT.INPUT,
          payload: payload(
            'ZIP_DUPLICATE_NAME',
            `ZIP 条目名歧义: ${ent.name}`,
            { name: ent.name, other: seen.get(ent.key) },
          ),
        };
      }
      seen.set(ent.key, ent.name);
    }
  }

  if (pathHits.length) {
    const first = pathHits[0];
    return {
      ok: false,
      exitCode: EXIT.INPUT,
      payload: payload(first.code, `ZIP 路径不安全: ${first.name}`, { entries: pathHits }),
    };
  }

  if (inventory.entryCount > SECURITY_BUDGET.maxEntries) {
    return {
      ok: false,
      exitCode: EXIT.BUDGET,
      payload: payload(
        'ZIP_ENTRY_BUDGET',
        `ZIP 条目数 ${inventory.entryCount} 超过 ${SECURITY_BUDGET.maxEntries}`,
      ),
    };
  }

  if (totalUncompressed > SECURITY_BUDGET.uncompressedTotal) {
    return {
      ok: false,
      exitCode: EXIT.BUDGET,
      payload: payload(
        'ZIP_UNCOMPRESSED_BUDGET',
        `ZIP 未压缩总量 ${totalUncompressed} 超过 ${SECURITY_BUDGET.uncompressedTotal}（512MiB）`,
        { totalUncompressed, limit: SECURITY_BUDGET.uncompressedTotal },
      ),
    };
  }

  if (encrypted) {
    return {
      ok: false,
      exitCode: EXIT.INPUT,
      payload: payload('INPUT_ENCRYPTED', '加密 OOXML / 加密 ZIP 条目：拒绝转换'),
    };
  }

  if (!hasOoxmlMarker) {
    return {
      ok: false,
      exitCode: EXIT.INPUT,
      payload: payload(
        'DOCX_NOT_OOXML',
        'ZIP 中没有 [Content_Types].xml 或 word/document.xml',
      ),
    };
  }

  const xmlHits = [];
  for (const ent of inventory.entries) {
    if (!isXmlZipName(ent.name) || ent.isDirectory) continue;
    const usz = Number(ent.uncompressedSize) || 0;
    if (usz > 256 * 1024) continue;
    const head = peekZipEntryText(inputPath, ent, 4096);
    if (!head) continue;
    if (/<!DOCTYPE/i.test(head) || /<!ENTITY/i.test(head) || /SYSTEM\s+["']/i.test(head)) {
      xmlHits.push({ name: ent.name, code: 'XML_DTD_ENTITY' });
    }
  }
  if (xmlHits.length) {
    return {
      ok: false,
      exitCode: EXIT.INPUT,
      payload: payload(
        'XML_DTD_ENTITY',
        `XML 含 DTD/ENTITY，拒绝展开: ${xmlHits[0].name}`,
        { entries: xmlHits },
      ),
    };
  }

  return {
    ok: true,
    inventory,
    inputBytes,
    inputSha256: sha256File(inputPath),
    totalUncompressed,
  };
}

export { shouldPreflightDocx };
