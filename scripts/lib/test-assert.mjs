// Field-path assertions. Failures always name the path; never pass vacuously.

export class AssertionError extends Error {
  constructor(message, { path = '$', expected, actual } = {}) {
    super(message);
    this.name = 'AssertionError';
    this.path = path;
    this.expected = expected;
    this.actual = actual;
  }
}

export class NotRunError extends Error {
  constructor(reason, message) {
    super(message || reason);
    this.name = 'NotRunError';
    this.reason = reason;
    this.status = 'not-run';
  }
}

export function inspectValue(v, max = 240) {
  let s;
  try {
    s = typeof v === 'string' ? v : JSON.stringify(v);
  } catch {
    s = String(v);
  }
  if (s == null) s = String(v);
  if (s.length > max) return `${s.slice(0, max)}…`;
  return s;
}

export function tokenizePath(path) {
  const raw = String(path || '$').replace(/^\$\.?/, '');
  if (!raw) return [];
  const parts = [];
  const re = /([^[.\]]+)|\[(\d+)\]|\[(['"])(.*?)\3\]/g;
  let m;
  while ((m = re.exec(raw))) {
    if (m[1] != null && m[1] !== '') parts.push(m[1]);
    else if (m[2] != null) parts.push(Number(m[2]));
    else parts.push(m[4]);
  }
  return parts;
}

export function getAt(obj, path) {
  const parts = Array.isArray(path) ? path : tokenizePath(path);
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

export function equal(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b) return false;
  if (a == null || b == null) return a === b;
  if (typeof a !== 'object') return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

export function assert(cond, path, message, extra = {}) {
  if (cond) return;
  throw new AssertionError(message || `assertion failed at ${path}`, { path, ...extra });
}

export function assertEqual(actual, expected, path) {
  if (equal(actual, expected)) return;
  throw new AssertionError(
    `${path}: expected ${inspectValue(expected)}, got ${inspectValue(actual)}`,
    { path, expected, actual },
  );
}

export function assertDeepEqual(actual, expected, path = '$') {
  const failures = [];
  function walk(a, e, p) {
    if (equal(a, e)) return;
    const ta = a === null ? 'null' : typeof a;
    const te = e === null ? 'null' : typeof e;
    if (te !== 'object' || ta !== 'object' || a == null || e == null || Array.isArray(a) !== Array.isArray(e)) {
      failures.push({ path: p, expected: e, actual: a });
      return;
    }
    if (Array.isArray(e)) {
      if (a.length !== e.length) {
        failures.push({
          path: `${p}.length`,
          expected: e.length,
          actual: a.length,
        });
      }
      const n = Math.max(a.length, e.length);
      for (let i = 0; i < n; i += 1) walk(a[i], e[i], `${p}[${i}]`);
      return;
    }
    const keys = new Set([...Object.keys(a), ...Object.keys(e)]);
    for (const k of keys) walk(a[k], e[k], `${p}.${k}`);
  }
  walk(actual, expected, path);
  if (failures.length === 0) return;
  const f = failures[0];
  throw new AssertionError(
    `${f.path}: expected ${inspectValue(f.expected)}, got ${inspectValue(f.actual)}`,
    f,
  );
}

export function assertClose(actual, expected, eps, path) {
  const a = Number(actual);
  const e = Number(expected);
  if (Number.isFinite(a) && Number.isFinite(e) && Math.abs(a - e) <= eps) return;
  throw new AssertionError(
    `${path}: expected ${e} (±${eps}), got ${actual}`,
    { path, expected, actual },
  );
}

export function assertMatch(actual, re, path) {
  const s = actual == null ? '' : String(actual);
  const r = re instanceof RegExp ? re : new RegExp(re);
  if (r.test(s)) return;
  throw new AssertionError(
    `${path}: expected to match ${r}, got ${inspectValue(s)}`,
    { path, expected: String(r), actual: s },
  );
}

export function assertNotMatch(actual, re, path) {
  const s = actual == null ? '' : String(actual);
  const r = re instanceof RegExp ? re : new RegExp(re);
  if (!r.test(s)) return;
  throw new AssertionError(
    `${path}: expected not to match ${r}, got ${inspectValue(s)}`,
    { path, expected: `not ${r}`, actual: s },
  );
}

export function assertIncludes(actual, needle, path) {
  const s = actual == null ? '' : String(actual);
  if (s.includes(needle)) return;
  throw new AssertionError(
    `${path}: expected to include ${inspectValue(needle)}, got ${inspectValue(s)}`,
    { path, expected: needle, actual: s },
  );
}

export function assertNotIncludes(actual, needle, path) {
  const s = actual == null ? '' : String(actual);
  if (!s.includes(needle)) return;
  throw new AssertionError(
    `${path}: expected not to include ${inspectValue(needle)}`,
    { path, expected: `not ${needle}`, actual: s },
  );
}

export function passedAssertion(path, extra = {}) {
  return { path, passed: true, ...extra };
}

export function failedAssertion(err) {
  return {
    path: err.path || '$',
    passed: false,
    message: err.message,
    expected: err.expected,
    actual: err.actual,
  };
}
