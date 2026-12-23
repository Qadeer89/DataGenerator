// Minimal static server for dist/ that applies the production security headers. Used by e2e tests and local checks.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { headersFor, SECURITY_HEADERS } from './security-headers.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.wasm': 'application/wasm', '.py': 'text/plain; charset=utf-8', '.whl': 'application/zip', '.zip': 'application/zip',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};

export function startServer({ root = path.resolve(import.meta.dirname, '..', 'dist'), port = 0, extraHeaders = {}, ads = !!process.env.ADSENSE_CLIENT } = {}) {
  const log = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    log.push({ method: req.method, path: url.pathname });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    let rel = decodeURIComponent(url.pathname);
    let file = path.join(root, rel);
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) {
      const page = path.join(root, '404.html');
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': TYPES['.html'] });
      return res.end(fs.existsSync(page) ? fs.readFileSync(page) : 'Not found');
    }
    const ext = path.extname(file);
    const immutable = rel.startsWith('/_astro/');
    res.writeHead(200, {
      ...headersFor(url.pathname, { ads }),
      ...extraHeaders,
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ origin: `http://127.0.0.1:${addr.port}`, log, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('serve.mjs')) {
  const s = await startServer({ port: Number(process.env.PORT ?? 4321) });
  console.log('serving on', s.origin);
}
