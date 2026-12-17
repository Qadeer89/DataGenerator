import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { startServer } from './server.mjs';
import { launch, save, ROOT } from './lib.mjs';
const res = { native: JSON.parse(execFileSync(path.join(ROOT, '.venv/Scripts/python.exe'), ['web/py/s7.py'], { cwd: ROOT, env: { ...process.env, PYTHONPATH: 'web/py' }, maxBuffer: 1e8 }).toString().trim().split('\n').pop()) };
for (const b of ['chrome', 'firefox', 'webkit']) {
  const browser = await launch(b); const srv = await startServer({ immutable: true });
  const page = await (await browser.newContext()).newPage();
  await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
  await page.evaluate(() => window.H.start('/worker.js'));
  await page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [], pyFiles: ['/py/gen.py', '/py/pipe.py', '/py/s7.py'] });
  const r = await page.evaluate(() => window.H.call('py', { code: "import sys, json\nsys.path.insert(0,'/home/pyodide')\nimport s7\njson.dumps(s7.run())" }));
  res[b] = JSON.parse(r); await browser.close(); await srv.close();
}
// compare
const strip = o => JSON.stringify(o, (k, v) => (k === 'seconds' || k === 'numpy' || k === 'pyarrow' || k === 'intp_itemsize_bytes' || k === 'default_int_itemsize_bytes') ? undefined : v);
res.allEnvironmentsIdentical = ['chrome', 'firefox', 'webkit'].every(b => strip(res[b]) === strip(res.native));
res.perEnvDiffs = {};
for (const b of ['chrome', 'firefox', 'webkit']) for (const k of Object.keys(res.native)) if (!['numpy', 'pyarrow', 'feistel', 'intp_itemsize_bytes', 'default_int_itemsize_bytes'].includes(k) && JSON.stringify(res[b][k]) !== JSON.stringify(res.native[k])) (res.perEnvDiffs[b] ??= []).push(k);
save('s7', res);
console.log('identical across native+3 browsers:', res.allEnvironmentsIdentical, JSON.stringify(res.perEnvDiffs));
for (const e of ['native', 'chrome', 'firefox', 'webkit']) console.log(e, res[e].numpy, 'chunk-indep', res[e].chunk_size_independent, 'rand-access', res[e].random_access_equal, 'feistel', Object.values(res[e].feistel).map(x => x.bijection && x.random_access_equal), Object.values(res[e].feistel).map(x => x.seconds));
