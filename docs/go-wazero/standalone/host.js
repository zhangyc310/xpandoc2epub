// The JS adapters see a private job root, never the user's filesystem or shell.
const process = { pid: 1, stderr: { write: log }, platform: "linux" };
const console = { log, warn: log, error: log };
const Buffer = {
  from: Uint8Array.from.bind(Uint8Array),
  alloc: (n) => new Uint8Array(n),
  isBuffer: (x) => x instanceof Uint8Array,
};
Object.assign(Uint8Array.prototype, {
  readUInt16LE(i) {
    return new DataView(this.buffer, this.byteOffset, this.length).getUint16(
      i,
      true,
    );
  },
  readUInt32LE(i) {
    return new DataView(this.buffer, this.byteOffset, this.length).getUint32(
      i,
      true,
    );
  },
  readBigUInt64LE(i) {
    return this.readUInt32LE(i) + 4294967296 * this.readUInt32LE(i + 4);
  },
  equals(b) {
    return this.length === b.length && this.every((x, i) => x === b[i]);
  },
  toString(enc) {
    return enc ? decode(this) : this.join(",");
  },
});
function encode(s) {
  return new Uint8Array(utf8(s));
}
function readBytes(p) {
  return new Uint8Array(readFile(p));
}
function inflate(raw, n) {
  const b = new Uint8Array(unzipRaw(raw));
  if (n !== undefined && b.length !== n) throw Error("ZIP size mismatch");
  return b;
}
class TextEncoder {
  encode(s) {
    return encode(s);
  }
}
class TextDecoder {
  constructor(enc) {
    this.enc = enc;
  }
  decode(b) {
    return this.enc === "windows-1252" ? decode1252(b) : decode(b);
  }
}
class URL {
  constructor(ref, base) {
    this.pathname = uriPath(ref, base);
  }
}
class Blob {
  constructor(parts) {
    this.data = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let offset = 0;
    for (const b of parts) {
      this.data.set(b, offset);
      offset += b.length;
    }
  }
  arrayBuffer() {
    return this.data.buffer;
  }
}
const crypto = {
  subtle: { digest: (name, b) => sha1bytes(b) },
  createHash() {
    const parts = [];
    return {
      update(b) {
        parts.push(typeof b === "string" ? encode(b) : b);
        return this;
      },
      digest() {
        return sha256hex(new Blob(parts).data);
      },
    };
  },
};
const path = {
  sep: "/",
  dirname: parentDir,
  extname: extension,
  join: (...p) => clean(p.join("/")),
  resolve: (...p) =>
    clean(p.reduce((a, b) => (b.startsWith("/") ? b : a + "/" + b), "")),
  basename: (p, s) => {
    const b = p.split("/").pop();
    return s && b.endsWith(s) ? b.slice(0, -s.length) : b;
  },
  relative: (root, p) => p.slice(root.length + 1),
};
function statSync(p) {
  const size = stat(p);
  if (size === -2) throw Error("missing " + p);
  return { size, isDirectory: () => size === -1, isFile: () => size >= 0 };
}
const fs = {
  openSync: readBytes,
  closeSync() {},
  readSync(fd, b, o, len, p) {
    const chunk = fd.subarray(p, p + len);
    b.set(chunk, o);
    return chunk.length;
  },
  readFileSync: (p, enc) => (enc ? decode(readBytes(p)) : readBytes(p)),
  writeFileSync: (p, v) => writeBytes(p, typeof v === "string" ? encode(v) : v),
  appendFileSync: (p, v) => appendBytes(p, encode(v)),
  readdirSync: (p) =>
    JSON.parse(list(p)).map((name) => ({
      name,
      ...statSync(path.join(p, name)),
    })),
  existsSync: (p) => stat(p) !== -2,
  statSync,
  mkdirSync: (p) => mkdir(p),
  rmSync: (p) => remove(p),
  renameSync: rename,
  cpSync: (p, q) => copyTree(p, q),
  copyFileSync: (p, q) => writeBytes(q, readBytes(p)),
};
function spawnSync(_, args) {
  const [file, out, kind] = args.slice(-3);
  try {
    const { svg, width, height } = render(readBytes(file), kind);
    writeBytes(out, encode(svg));
    return { status: 0, stdout: JSON.stringify({ ok: true, width, height }) };
  } catch (e) {
    return {
      status: 1,
      stdout: JSON.stringify({ ok: false, message: String(e) }),
    };
  }
}
const host = {
  "node:fs": fs,
  "node:path": path,
  "node:crypto": crypto,
  "node:zlib": { inflateRawSync: inflate },
  spawnSync,
  createHash: crypto.createHash,
};
