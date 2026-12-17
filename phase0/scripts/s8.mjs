// S8: self-hosted wheels under connect-src 'self'; privacy canary test; Faker determinism.
import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { startServer } from './server.mjs';
import { launch, save, ROOT } from './lib.mjs';
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime', 'manifest.json'), 'utf8'));
const wheel = n => 'runtime/' + manifest.extraWheels.find(x => x.name === n).file;
const BASE = "default-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'";
const native = JSON.parse(execFileSync(path.join(ROOT, '.venv/Scripts/python.exe'), ['web/py/s8.py'], { cwd: ROOT, env: { ...process.env, PYTHONPATH: 'web/py' } }).toString().trim().split('\n').pop());
const out = { native, browsers: {} };
for (const b of ['chrome', 'firefox']) {
  const browser = await launch(b); const srv = await startServer({ immutable: true, csp: BASE, workerCsp: BASE });
  const ctx = await browser.newContext({ acceptDownloads: true }); const page = await ctx.newPage();
  const reqs = []; ctx.on('request', r => reqs.push({ url: r.url(), method: r.method(), post: r.postData() || '', headers: JSON.stringify(r.headers()) }));
  await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
  await page.evaluate(() => window.H.start('/worker.js'));
  const boot = await page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [srv.origin + '/' + wheel('faker'), srv.origin + '/' + wheel('xlsxwriter')], pyFiles: ['/py/gen.py', '/py/pipe.py', '/py/fmts.py', '/py/s8.py'] });
  const fk = JSON.parse(await page.evaluate(() => window.H.call('py', { code: "import sys, json\nsys.path.insert(0,'/home/pyodide')\nimport s8\njson.dumps(s8.run())" })));
  // generate + export through every local sink so that a leak would have a chance to show
  const csv = await page.evaluate(() => window.H.call('pipeline', { rows: 200000, chunkRows: 50000, runId: 'canary-csv' }));
  const pqr = await page.evaluate(() => window.H.call('parquetRun', { rows: 100000, chunkRows: 50000, runId: 'canary-pq' }));
  const post = await page.evaluate(() => window.H.call('pipeline', { rows: 100000, chunkRows: 50000, runId: 'canary-blob', sink: 'post' }));
  const [d1] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.H.downloadOpfs('canary-csv.part', 'a.csv'))]); await d1.path();
  const [d2] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.H.downloadParts('b.csv'))]); await d2.path();
  // canaries = real generated values (first row of seed 7)
  const canaries = ['iqra.ansari.1@example.com', 'cd75de2f-91b9-0eac-badc-ec4de7b4214f', 'Iqra Ansari', '+92 300 0008772'];
  const hit = reqs.filter(r => canaries.some(c => r.url.includes(c) || r.post.includes(c) || r.headers.includes(c)));
  // negative control: a deliberate leak to our own server must be detected by the same detector
  await page.evaluate(() => fetch('/leak-test', { method: 'POST', body: 'iqra.ansari.1@example.com' }));
  await page.waitForTimeout(300);
  const ctrl = reqs.filter(r => r.post.includes('iqra.ansari.1@example.com'));
  const offOrigin = reqs.filter(r => !r.url.startsWith(srv.origin) && !r.url.startsWith('blob:') && !r.url.startsWith('data:'));
  const pypi = reqs.filter(r => /pypi|jsdelivr|cdn\./.test(r.url));
  out.browsers[b] = { bootMs: boot.total_ms, micropipFromOwnOrigin: boot.micropip_install_ms, faker: fk, fakerMatchesNative: Object.fromEntries(['names', 'address', 'email', 'company', 'date_of_birth_relative_to_today', 'date_between_fixed_range'].map(k => [k, fk[k] === native[k]])),
    exports: { csvOk: csv.ok, parquetOk: pqr.ok, blobOk: post.ok }, totalRequests: reqs.length, requestsToOtherOrigins: offOrigin.map(r => r.url), requestsToPypiOrCdn: pypi.map(r => r.url),
    canaryHitsInRequests: hit.length, detectorNegativeControlCaught: ctrl.length === 1, postRequestsSeenByServer: srv.log.filter(r => r.method === 'POST').map(r => ({ url: r.url, bytes: r.bodyBytes })),
    workerCspViolations: await page.evaluate(() => window.H.call('violations')) };
  console.log(b, JSON.stringify({ ...out.browsers[b], faker: undefined }).slice(0, 900));
  await browser.close(); await srv.close();
}
save('s8', out);
