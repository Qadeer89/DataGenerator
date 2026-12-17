// JS equivalents of the Python kernel work, for the D4 comparison. Uses mulberry32 (NOT a deterministic Philox replica),
// so these numbers are an optimistic upper bound for a deterministic JS implementation.
const N = 50000;
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function timeit(fn, minTime = 600, maxIter = 60) { fn(); let it = 0; const t0 = performance.now(); for (;;) { fn(); it++; const el = performance.now() - t0; if (el >= minTime || it >= maxIter) return el / it / 1000; } }
const rate = (n, fn, mt) => Math.round(n / timeit(fn, mt));
const HEX = []; for (let i = 0; i < 256; i++) HEX.push(i.toString(16).padStart(2, '0'));
const NAMES = []; for (let a = 0; a < 60; a++) for (let b = 0; b < 60; b++) NAMES.push(`First${a} Last${b}`);
const LOWER = NAMES.map(n => n.toLowerCase().replace(' ', '.'));
const CITIES = ['Lahore', 'Karachi', 'Islamabad', 'Rawalpindi', 'London', 'Dubai', 'Toronto', 'Austin', 'Berlin', 'Doha', 'Sydney', 'Paris'];
const STATUS = ['active', 'pending', 'suspended', 'closed'], CUM = [0.6, 0.85, 0.95, 1.0];
const DAYS = []; { const d0 = Date.UTC(1960, 0, 1); for (let i = 0; i < 20000; i++) DAYS.push(new Date(d0 + i * 86400000).toISOString().slice(0, 10)); }
const D2020 = Date.UTC(2020, 0, 1) / 1000;
const pad = (n, w) => String(n).padStart(w, '0');
const uuid = (r) => { const a = (r() * 4294967296) >>> 0, b = (r() * 4294967296) >>> 0, c = (r() * 4294967296) >>> 0, d = (r() * 4294967296) >>> 0;
  return HEX[a >>> 24] + HEX[a >>> 16 & 255] + HEX[a >>> 8 & 255] + HEX[a & 255] + '-' + HEX[b >>> 24] + HEX[b >>> 16 & 255] + '-' + HEX[b >>> 8 & 255] + HEX[b & 255] + '-' + HEX[c >>> 24] + HEX[c >>> 16 & 255] + '-' + HEX[c >>> 8 & 255] + HEX[c & 255] + HEX[d >>> 24] + HEX[d >>> 16 & 255] + HEX[d >>> 8 & 255] + HEX[d & 255]; };
function row(i, r) {
  const ni = (r() * NAMES.length) | 0, s = r(), secs = (r() * 157680000) | 0, day = Math.floor(secs / 86400), sod = secs % 86400;
  const ts = new Date((D2020 + secs) * 1000).toISOString().slice(0, 19).replace('T', ' ');
  return [i + 1, uuid(r), NAMES[ni], LOWER[ni] + '.' + (i + 1) + '@example.com', '+92 300 000' + pad((r() * 10000) | 0, 4), DAYS[(r() * 20000) | 0],
    r() < 0.02 ? null : CITIES[(r() * 12) | 0], Math.round(r() * 1e7) / 100, STATUS[CUM.findIndex(c => s < c)], ts];
}
const needQ = s => /[",\n\r]/.test(s);
const guard = s => /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
const csvLine = c => c.map(v => v === null ? '' : typeof v === 'number' ? String(v) : (v = guard(v), needQ(v) ? '"' + v.replace(/"/g, '""') + '"' : v)).join(',');
const sqlTuple = c => '(' + c.map(v => v === null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + v.replace(/'/g, "''") + "'").join(', ') + ')';
const NAMES10 = ['id', 'uuid', 'name', 'email', 'phone', 'dob', 'city', 'amount', 'status', 'created'];
const json = c => JSON.stringify(Object.fromEntries(c.map((v, i) => [NAMES10[i], v])));

export function run() {
  const out = {}; const r = mulberry32(1);
  const f64 = new Float64Array(N), i32 = new Int32Array(N);
  out['seq_int'] = rate(N, () => { for (let i = 0; i < N; i++) i32[i] = i; });
  out['uniform_int'] = rate(N, () => { for (let i = 0; i < N; i++) i32[i] = 1 + ((r() * 999999) | 0); });
  out['normal_float(Box-Muller)'] = rate(N, () => { for (let i = 0; i < N; i++) f64[i] = 50 + 10 * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185307179586 * r()); });
  out['weighted_choice'] = rate(N, () => { for (let i = 0; i < N; i++) { const x = r(); i32[i] = x < .5 ? 0 : x < .8 ? 1 : x < .95 ? 2 : 3; } });
  out['uuid(hex table string)'] = rate(N, () => { let s; for (let i = 0; i < N; i++) s = uuid(r); return s; });
  out['email_unique(string concat)'] = rate(N, () => { let s; for (let i = 0; i < N; i++) s = LOWER[(r() * 3600) | 0] + '.' + i + '@example.com'; return s; });
  out['phone_format(padStart)'] = rate(N, () => { let s; for (let i = 0; i < N; i++) s = '+92 300 000' + pad((r() * 10000) | 0, 4); return s; });
  out['e2e generate+csv(guard ON)'] = rate(N, () => { const a = new Array(N); for (let i = 0; i < N; i++) a[i] = csvLine(row(i, r)); return a.join('\n'); });
  out['e2e generate+sql'] = rate(N, () => { const a = new Array(N); for (let i = 0; i < N; i++) a[i] = sqlTuple(row(i, r)); return a.join(',\n'); });
  out['e2e generate+ndjson(JSON.stringify)'] = rate(N, () => { const a = new Array(N); for (let i = 0; i < N; i++) a[i] = json(row(i, r)); return a.join('\n'); });
  return out;
}
