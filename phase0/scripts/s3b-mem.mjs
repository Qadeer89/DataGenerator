// S3b: where does memory growth come from? null sink vs OPFS sink, with private bytes and post-run release.
import fs from 'node:fs'; import path from 'node:path';
import { startServer } from './server.mjs';
import { launch, save, sampler, procMem, sleep, ROOT } from './lib.mjs';
import { chromium } from 'playwright';
const PERSIST = process.env.PERSIST === '1';
const b = process.argv[2] || 'chrome';
let browser, ctx;
if (PERSIST) { const dir = path.join(ROOT, '.cache', 'playwright_persistent_profile_' + Date.now()); ctx = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, args: ['--enable-precise-memory-info'] }); }
else { browser = await launch(b); ctx = await browser.newContext(); }
const srv = await startServer({ immutable: true });
const page = await ctx.newPage();
await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
await page.evaluate(() => window.H.start('/worker.js'));
await page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [], pyFiles: ['/py/gen.py', '/py/pipe.py'] });
const out = { browser: b, persistentProfile: PERSIST, runs: [] };
const rowsN = 3_000_000;
for (const [label, sink] of [['null sink', 'null'], ['opfs sink', 'opfs'], ['opfs sink again', 'opfs']]) {
  const before = await procMem(b); const s = sampler(b, 1000);
  const r = await page.evaluate(a => window.H.call('pipeline', a), { rows: rowsN, chunkRows: 50_000, format: 'csv', runId: 'mem-' + label.replace(/ /g, '-'), sink });
  const mem = await s.stop();
  await sleep(6000); const idle6s = await procMem(b);
  out.runs.push({ label, before, idleAfter6s: idle6s, run: { ok: r.ok, bytes: r.bytes, totalMs: r.totalMs, wasmHeapMB: r.wasmHeapMB }, wsSeries: mem.samples.map(x => x.workingSetMB), privSeries: mem.samples.map(x => x.privateMB) });
  console.log(label, 'before', before.workingSetMB + '/' + before.privateMB, 'peak', mem.peakWS + '/' + mem.peakPrivate, 'idle+6s', idle6s.workingSetMB + '/' + idle6s.privateMB);
}
// does cleanup / closing handle release it? delete staging files, wait, measure
const del = await page.evaluate(() => window.H.call('cleanupOrphans')); await sleep(6000);
out.afterCleanup = { del, mem: await procMem(b) }; console.log('after cleanup', JSON.stringify(out.afterCleanup));
await ctx.close(); if (browser) await browser.close(); await srv.close();
out.afterBrowserClose = await procMem(b);
save('s3b-mem-' + b + (PERSIST ? '-persistent' : ''), out); console.log('after browser close', out.afterBrowserClose);
