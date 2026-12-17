// S2: throughput. Runs the same kernel natively (CPython), in Pyodide (Chrome, Firefox) and the JS equivalents.
import fs from 'node:fs';
import path from 'node:path';
import { startServer, warmBrotli } from './server.mjs';
import { launch, machine, save, ROOT } from './lib.mjs';

warmBrotli();
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime', 'manifest.json'), 'utf8'));
const w = n => 'runtime/' + manifest.extraWheels.find(x => x.name === n).file;
const out = { machine: machine(), engines: {} };
const browsers = (process.argv[2] || 'chrome,firefox').split(',');
for (const b of browsers) {
  const browser = await launch(b); const srv = await startServer({ immutable: true });
  const page = await (await browser.newContext()).newPage();
  await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
  await page.evaluate(() => window.H.start('/worker.js'));
  const boot = await page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'],
    wheels: ['faker', 'xlsxwriter'].map(n => srv.origin + '/' + w(n)), pyFiles: ['/py/gen.py', '/py/bench.py'] });
  const t = Date.now();
  const py = await page.evaluate(() => window.H.call('py', { code: "import sys, json\nsys.path.insert(0,'/home/pyodide')\nimport bench\njson.dumps(bench.run_all())" }));
  out.engines[b + '_pyodide'] = { browserVersion: browser.version(), boot, wallSeconds: (Date.now() - t) / 1000, results: JSON.parse(py) };
  out.engines[b + '_js'] = { browserVersion: browser.version(), results: await page.evaluate(() => window.H.call('jsbench')) };
  console.log(b, 'done', out.engines[b + '_pyodide'].wallSeconds, 's');
  await browser.close(); await srv.close();
}
save('s2-browser-' + browsers.join('-'), out);
