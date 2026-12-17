// Downloads the pinned Pyodide runtime closure into ./runtime (self-hosted layout) and records sizes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const NM = path.join(ROOT, 'node_modules', 'pyodide');
const OUT = path.join(ROOT, 'runtime');
const CDN = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
const WANT = ['micropip', 'pandas', 'pyarrow', 'tzdata', 'lxml'];
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const sizes = b => ({ bytes: b.length, gzip9: zlib.gzipSync(b, { level: 9 }).length,
  brotli11: zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: b.length } }).length });

fs.mkdirSync(path.join(OUT, 'wheels'), { recursive: true });
const manifest = { pyodide: '314.0.8', generatedAt: new Date().toISOString(), core: [], packages: [], extraWheels: [] };

// core files come from the pinned npm package (integrity is covered by package-lock.json)
for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) {
  const b = fs.readFileSync(path.join(NM, f));
  fs.writeFileSync(path.join(OUT, f), b);
  manifest.core.push({ file: f, sha256: sha(b), ...sizes(b) });
}

const lock = JSON.parse(fs.readFileSync(path.join(NM, 'pyodide-lock.json'), 'utf8'));
const seen = new Set();
const walk = n => { if (seen.has(n)) return; const p = lock.packages[n]; if (!p) throw new Error('missing ' + n); seen.add(n); (p.depends || []).forEach(walk); };
WANT.forEach(walk);

for (const n of [...seen].sort()) {
  const p = lock.packages[n];
  const dest = path.join(OUT, p.file_name);
  let b;
  if (fs.existsSync(dest) && sha(fs.readFileSync(dest)) === p.sha256) b = fs.readFileSync(dest);
  else {
    const r = await fetch(CDN + p.file_name);
    if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`);
    b = Buffer.from(await r.arrayBuffer());
    if (sha(b) !== p.sha256) throw new Error(`${n}: sha256 mismatch`);
    fs.writeFileSync(dest, b);
  }
  manifest.packages.push({ name: n, version: p.version, file: p.file_name, sha256: p.sha256, ...sizes(b) });
  console.log('ok', n, p.version, b.length);
}

// pure python wheels that are NOT in the Pyodide distribution: pinned from PyPI, sha256 from PyPI metadata
for (const name of ['faker', 'xlsxwriter']) {
  const meta = await (await fetch(`https://pypi.org/pypi/${name}/json`)).json();
  const w = meta.urls.find(u => u.packagetype === 'bdist_wheel' && u.filename.endsWith('-py3-none-any.whl'));
  const r = await fetch(w.url); const b = Buffer.from(await r.arrayBuffer());
  if (sha(b) !== w.digests.sha256) throw new Error(`${name}: sha256 mismatch`);
  fs.writeFileSync(path.join(OUT, 'wheels', w.filename), b);
  manifest.extraWheels.push({ name, version: meta.info.version, file: 'wheels/' + w.filename, sha256: w.digests.sha256, ...sizes(b) });
  console.log('ok(PyPI)', name, meta.info.version, b.length);
}

const tot = k => [...manifest.core, ...manifest.packages, ...manifest.extraWheels].reduce((a, x) => a + x[k], 0);
manifest.totals = { bytes: tot('bytes'), gzip9: tot('gzip9'), brotli11: tot('brotli11') };
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('TOTAL', manifest.totals);
