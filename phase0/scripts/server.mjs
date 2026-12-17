// Spike harness static server. Test tool only, never deployed.
// Lets each spike choose response headers (CSP, COOP/COEP, caching) and records every request.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.wasm': 'application/wasm', '.zip': 'application/zip', '.whl': 'application/zip', '.py': 'text/plain; charset=utf-8', '.css': 'text/css' };
const COMPRESSIBLE = new Set(['.wasm', '.js', '.mjs', '.json', '.py', '.html', '.zip', '.whl']);
const brCache = new Map();

export function startServer(opts = {}) {
  const o = { csp: null, workerCsp: null, coop: null, coep: null, immutable: false, brotli: true, mounts: {}, ...opts };
  const mounts = { '/runtime/': path.join(ROOT, 'runtime'), '/dist/': path.join(ROOT, 'dist'), '/': path.join(ROOT, 'web'), ...o.mounts };
  const log = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const rec = { method: req.method, url: u.pathname + u.search, bodyBytes: 0, body: '' };
    log.push(rec);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => { const b = Buffer.concat(chunks); rec.bodyBytes = b.length; rec.body = b.toString('utf8', 0, 4096); res.writeHead(204); res.end(); });
      return;
    }
    const pref = Object.keys(mounts).filter(p => u.pathname.startsWith(p)).sort((a, b) => b.length - a.length)[0];
    const rel = decodeURIComponent(u.pathname.slice(pref.length)) || 'index.html';
    const file = path.resolve(mounts[pref], rel);
    if (!file.startsWith(path.resolve(mounts[pref])) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    const ext = path.extname(file);
    const h = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' };
    if (o.csp && !(o.noWorkerCsp && /worker/.test(u.pathname))) h['Content-Security-Policy'] = o.csp;
    if (o.workerCsp && /worker/.test(u.pathname)) h['Content-Security-Policy'] = o.workerCsp;
    if (o.coop) h['Cross-Origin-Opener-Policy'] = o.coop;
    if (o.coep) h['Cross-Origin-Embedder-Policy'] = o.coep;
    h['Cache-Control'] = o.immutable ? 'public, max-age=31536000, immutable' : 'no-store';
    let body = fs.readFileSync(file);
    if (o.brotli && COMPRESSIBLE.has(ext) && /\bbr\b/.test(req.headers['accept-encoding'] || '')) {
      let b = brCache.get(file);
      if (!b) { b = zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } }); brCache.set(file, b); }
      body = b; h['Content-Encoding'] = 'br'; h['Vary'] = 'Accept-Encoding';
    }
    h['Content-Length'] = body.length; rec.sent = body.length; rec.status = 200; rec.enc = h['Content-Encoding'] || 'identity';
    res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : body);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, port: server.address().port, origin: `http://127.0.0.1:${server.address().port}`, log, close: () => new Promise(c => server.close(c)) })));
}

// Warm the brotli cache so request timing during tests does not include compression time.
export function warmBrotli() {
  for (const dir of [path.join(ROOT, 'runtime'), path.join(ROOT, 'runtime', 'wheels')]) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f); const ext = path.extname(p);
      if (!fs.statSync(p).isFile() || !COMPRESSIBLE.has(ext) || brCache.has(p)) continue;
      const body = fs.readFileSync(p);
      brCache.set(p, zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } }));
    }
  }
}

if (process.argv[1] === import.meta.filename) {
  const s = await startServer({ immutable: false });
  console.log('harness on', s.origin);
}
