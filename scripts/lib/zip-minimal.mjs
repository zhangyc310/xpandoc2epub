#!/usr/bin/env node
// Tiny ZIP (DEFLATE) writer. Node stdlib only. Timestamps frozen for stable bytes.

import { deflateRawSync, crc32 } from 'node:zlib';

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const VERSION = 20;
const METHOD_DEFLATE = 8;

/** 2026-09-07 00:00:00 UTC as DOS time/date. */
const DOS_TIME = (0 << 11) | (0 << 5) | 0;
const DOS_DATE = ((2026 - 1980) << 9) | (9 << 5) | 7;

function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) return Buffer.from(data);
  return Buffer.from(String(data), 'utf8');
}

function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n & 0xffff, 0);
  return b;
}

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

/**
 * @param {Record<string, string | Uint8Array | Buffer>} files
 * @returns {Buffer}
 */
export function zipDeflate(files) {
  const names = Object.keys(files);
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const name of names) {
    const data = toBuffer(files[name]);
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data) >>> 0;
    const nameBuf = Buffer.from(name.replace(/\\/g, '/'), 'utf8');

    const local = Buffer.concat([
      u32(LOCAL_SIG),
      u16(VERSION),
      u16(0),
      u16(METHOD_DEFLATE),
      u16(DOS_TIME),
      u16(DOS_DATE),
      u32(crc),
      u32(compressed.length),
      u32(data.length),
      u16(nameBuf.length),
      u16(0),
      nameBuf,
      compressed,
    ]);

    const central = Buffer.concat([
      u32(CENTRAL_SIG),
      u16(VERSION),
      u16(VERSION),
      u16(0),
      u16(METHOD_DEFLATE),
      u16(DOS_TIME),
      u16(DOS_DATE),
      u32(crc),
      u32(compressed.length),
      u32(data.length),
      u16(nameBuf.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      nameBuf,
    ]);

    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const cd = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    u32(EOCD_SIG),
    u16(0),
    u16(0),
    u16(names.length),
    u16(names.length),
    u32(cd.length),
    u32(offset),
    u16(0),
  ]);

  return Buffer.concat([...locals, cd, eocd]);
}

