// Vendors the pinned Pyodide runtime closure into public/runtime (self-hosted, sha256 verified, no CDN at runtime).
// Core files come from the exact-pinned npm package; wheels come from the Pyodide CDN once, at build time, verified against pyodide-lock.json sha256.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const NM = path.join(ROOT, 'node_modules', 'pyodide');
const OUT = path.join(ROOT, 'public', 'runtime');
const VERSION = JSON.parse(fs.readFileSync(path.join(NM, 'package.json'), 'utf8')).version;
const CDN = `https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`;
const WANT = ['numpy', 'pandas', 'pyarrow', 'tzdata'];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

fs.mkdirSync(OUT, { recursive: true });
const manifest = { pyodide: VERSION, files: [] };
for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) {
  const b = fs.readFileSync(path.join(NM, f));
  fs.writeFileSync(path.join(OUT, f), b);
  manifest.files.push({ file: f, sha256: sha(b), bytes: b.length });
}
const lock = JSON.parse(fs.readFileSync(path.join(NM, 'pyodide-lock.json'), 'utf8'));
const seen = new Set();
const walk = (n) => {
  if (seen.has(n)) return;
  const p = lock.packages[n];
  if (!p) throw new Error('package missing in lock: ' + n);
  seen.add(n);
  (p.depends || []).forEach(walk);
};
WANT.forEach(walk);
for (const n of [...seen].sort()) {
  const p = lock.packages[n];
  const dest = path.join(OUT, p.file_name);
  let b = fs.existsSync(dest) ? fs.readFileSync(dest) : null;
  if (!b || sha(b) !== p.sha256) {
    const r = await fetch(CDN + p.file_name);
    if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`);
    b = Buffer.from(await r.arrayBuffer());
    if (sha(b) !== p.sha256) throw new Error(`${n}: sha256 mismatch, refusing to vendor`);
    fs.writeFileSync(dest, b);
  }
  manifest.files.push({ file: p.file_name, sha256: p.sha256, bytes: b.length, package: n, version: p.version });
  console.log('ok', n, p.version, b.length);
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('total MB', (manifest.files.reduce((a, x) => a + x.bytes, 0) / 1e6).toFixed(1));
