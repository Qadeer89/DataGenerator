// S1: runtime size and init time
import fs from 'node:fs';
import path from 'node:path';
import { startServer, warmBrotli } from './server.mjs';
import { launch, machine, save, bootPage, ROOT } from './lib.mjs';

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime', 'manifest.json'), 'utf8'));
warmBrotli();
const faker = manifest.extraWheels.find(w => w.name === 'faker').file, xl = manifest.extraWheels.find(w => w.name === 'xlsxwriter').file;
const out = { machine: machine(), manifestTotals: manifest.totals, browsers: {} };

async function oneLoad(page, srv, label) {
  const mark = srv.log.length;
  const T = await bootPage(page, srv.origin, { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'],
    wheels: [srv.origin + '/' + 'runtime/' + faker, srv.origin + '/' + 'runtime/' + xl], pyFiles: [] });
  const reqs = srv.log.slice(mark).filter(r => r.sent);
  const fk = await page.evaluate(() => window.H.call('py', { code: "import faker, xlsxwriter, numpy, pandas, pyarrow\n[faker.VERSION, xlsxwriter.__version__, numpy.__version__, pandas.__version__, pyarrow.__version__]" }));
  const info = await page.evaluate(() => window.H.call('info'));
  return { label, timings: T, requests: reqs.length, transferredBytes: reqs.reduce((a, r) => a + r.sent, 0), versions: fk, memory: info };
}

for (const b of ['chrome', 'firefox', 'webkit']) {
  const res = {};
  try {
    const browser = await launch(b);
    res.browserVersion = browser.version();
    const srv = await startServer({ immutable: true, brotli: true });
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    res.cold = await oneLoad(page, srv, 'cold');
    res.warm = await oneLoad(page, srv, 'warm (HTTP cache)');
    if (b === 'chrome') {
      for (const [label, cpu, net] of [['cpu4x_noNetThrottle', 4, null], ['cpu6x_noNetThrottle', 6, null], ['cpu4x_fast4g', 4, { download: 9 * 1024 * 1024 / 8, upload: 1.6 * 1024 * 1024 / 8, latency: 170 }]]) {
        const c2 = await browser.newContext(); const p2 = await c2.newPage(); const cdp = await c2.newCDPSession(p2);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
        if (net) await cdp.send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: net.download, uploadThroughput: net.upload, latency: net.latency });
        res[label] = await oneLoad(p2, srv, label); await c2.close();
      }
    }
    await browser.close(); await srv.close();
  } catch (e) { res.error = String(e.stack || e); }
  out.browsers[b] = res;
  console.log(b, res.error ? 'ERROR ' + res.error.split('\n')[0] : `cold total ${res.cold.timings.total_ms} ms, ${(res.cold.transferredBytes / 1e6).toFixed(1)} MB, warm ${res.warm.timings.total_ms} ms`);
}
save('s1', out);
