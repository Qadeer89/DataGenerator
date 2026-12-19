// Release gate for a production build: fails if dist/ is not a self-contained production site.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const APP = path.resolve(import.meta.dirname, '..');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).replace(/\\/g, '/')]);
}

export function verifyDist(dist = path.join(APP, 'dist'), origin = process.env.SITE_URL || 'https://data.tetratrack.top') {
  const problems = [];
  if (!fs.existsSync(dist)) return ['dist/ does not exist: run npm run build'];
  const files = listFiles(dist);
  const has = new Set(files);
  for (const f of ['index.html', '404.html', 'generator/index.html', 'sitemap.xml', 'robots.txt', 'runtime/manifest.json', 'py/tdg_engine.py']) {
    if (!has.has(f)) problems.push(`missing ${f}`);
  }
  for (const f of files) {
    if (f.endsWith('.map')) problems.push(`source map: ${f}`);
    if (/(^|\/)(\.env|package\.json|node_modules)|\.(ts|tsx|astro|pem|key)$/.test(f)) problems.push(`not a build artifact: ${f}`);
  }
  // Our own output only; vendored runtime files are covered by their checksums instead.
  for (const f of files.filter((x) => !x.startsWith('runtime/') && /\.(html|js|css|xml|txt|py)$/.test(x))) {
    const text = fs.readFileSync(path.join(dist, f), 'utf8');
    if (/https?:\/\/(localhost|127\.0\.0\.1)|example\.invalid/.test(text)) problems.push(`development URL in ${f}`);
    if (/googlesyndication|adsbygoogle|ca-pub-/.test(text)) problems.push(`advertising code in ${f}`);
    if (/<(script|img|iframe)[^>]+src="(https?:)?\/\//.test(text) || /<link[^>]+rel="(stylesheet|preload|modulepreload|preconnect)"[^>]+href="(https?:)?\/\//.test(text)) {
      problems.push(`third-party asset in ${f}`);
    }
    if (f.endsWith('.html')) {
      for (const [, url] of text.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
        const rel = url.slice(1);
        if (!has.has(rel) && !has.has(`${rel}index.html`)) problems.push(`broken link ${url} in ${f}`);
      }
    }
  }
  if (has.has('sitemap.xml')) {
    for (const [, loc] of fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
      if (!loc.startsWith(`${origin}/`)) problems.push(`sitemap URL outside ${origin}: ${loc}`);
      else if (!has.has(`${loc.slice(origin.length + 1)}index.html`)) problems.push(`sitemap URL without a page: ${loc}`);
    }
  }
  if (has.has('runtime/manifest.json')) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'runtime/manifest.json'), 'utf8'));
    for (const { file, sha256 } of manifest.files) {
      if (!has.has(`runtime/${file}`)) problems.push(`runtime file missing: ${file}`);
      else if (sha(path.join(dist, 'runtime', file)) !== sha256) problems.push(`runtime checksum mismatch: ${file}`);
    }
  }
  return problems;
}

if (process.argv[1]?.endsWith('verify-dist.mjs')) {
  const problems = verifyDist();
  for (const p of problems) process.stderr.write(`FAIL ${p}\n`);
  process.stdout.write(problems.length ? `${problems.length} problem(s)\n` : 'dist verified\n');
  process.exit(problems.length ? 1 : 0);
}
