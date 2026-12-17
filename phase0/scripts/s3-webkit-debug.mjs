import { startServer } from './server.mjs';
import { launch } from './lib.mjs';
const browser = await launch('webkit'); const srv = await startServer({ immutable: true });
const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
console.log('main', JSON.stringify(await page.evaluate(() => window.H.mainFeatures())));
await page.evaluate(() => window.H.start('/worker.js'));
await page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [], pyFiles: ['/py/gen.py', '/py/pipe.py'] });
console.log('worker', JSON.stringify(await page.evaluate(() => window.H.call('features'))));
for (const rows of [100_000, 500_000, 1_700_000]) {
  try { console.log('opfs', rows, JSON.stringify(await page.evaluate(a => window.H.call('pipeline', a), { rows, chunkRows: 50_000, format: 'csv', runId: 'dbg' + rows }))); }
  catch (e) { console.log('opfs', rows, 'THROWN', String(e).slice(0, 200)); }
}
await browser.close(); await srv.close();
