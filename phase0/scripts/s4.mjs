// S4: OPFS lifecycle: orphan recovery with Web Locks, writer collision, quota exceeded, download then delete.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { chromium } from 'playwright';
import { startServer } from './server.mjs';
import { launch, save, sleep, ROOT } from './lib.mjs';
const which = process.argv[2] || 'chrome';
let browser, ctx;
if (which === 'chrome') ctx = await chromium.launchPersistentContext(path.join(ROOT, '.cache', 'playwright_persistent_profile_' + Date.now()), { channel: 'chrome', headless: true, acceptDownloads: true });
else { browser = await launch(which); ctx = await browser.newContext({ acceptDownloads: true }); }
const srv = await startServer({ immutable: true });
const out = { browser: which, tests: {} };
const BOOT = { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [], pyFiles: ['/py/gen.py', '/py/pipe.py'] };
async function open(boot = false) {
  const p = await ctx.newPage(); await p.goto(srv.origin + '/index.html'); await p.waitForFunction('window.HREADY === true'); await p.evaluate(() => window.H.start('/worker.js'));
  if (boot) await p.evaluate(a => window.H.call('boot', a), BOOT); return p;
}
const call = (p, op, args) => p.evaluate(([o, a]) => window.H.call(o, a), [op, args]);
const crcFile = f => { let c = 0; const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(1 << 22); let n; while ((n = fs.readSync(fd, b, 0, b.length, null)) > 0) c = zlib.crc32(b.subarray(0, n), c); fs.closeSync(fd); return c; };

// 4a + 4b: orphan recovery and writer collision
const A = await open(true);
await A.evaluate(() => { window.pA = window.H.call('pipeline', { rows: 1_000_000, chunkRows: 50_000, runId: 'orphanA', stopAfterChunks: 3 }); });
await A.waitForFunction("window.H.stopped === 'orphanA'", null, { timeout: 120000 });
const B = await open(false);
const listB = await call(B, 'listStaging');
const collision = await call(B, 'tryOpen', { name: 'orphanA.part' });
const cleanupWhileActive = await call(B, 'cleanupOrphans');
await A.close();                       // tab dies mid write: lock released, handle open, file left behind
await sleep(1500);
const C = await open(false);
const listAfterCrash = await call(C, 'listStaging');
const cleanupAfterCrash = await call(C, 'cleanupOrphans');
const listAfterCleanup = await call(C, 'listStaging');
out.tests.orphan_recovery = { stagingSeenByOtherTabWhileActive: listB, secondWriterOpenResult: collision, cleanupByOtherTabWhileActive: cleanupWhileActive,
  stagingAfterTabClosedMidWrite: listAfterCrash, cleanupAfterTabClosed: cleanupAfterCrash, stagingAfterCleanup: listAfterCleanup,
  pass: !!(collision.opened === false && cleanupWhileActive.removed.length === 0 && cleanupWhileActive.kept.includes('orphanA.part') && cleanupAfterCrash.removed.includes('orphanA.part') && listAfterCleanup.length === 0) };
await B.close(); await C.close();
console.log('4a/4b', JSON.stringify(out.tests.orphan_recovery).slice(0, 700));

// 4c: quota exceeded (Chromium only: CDP override)
if (which === 'chrome') {
  const Q = await open(true); const cdp = await ctx.newCDPSession(Q);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: srv.origin, quotaSize: 50 * 1024 * 1024 });
  const est = await call(Q, 'estimate');
  const r = await call(Q, 'pipeline', { rows: 1_000_000, chunkRows: 50_000, runId: 'quota1' });
  const left = await call(Q, 'listStaging');
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: srv.origin });
  out.tests.quota_exceeded = { quotaSeenByPage: est, run: r, stagingAfterFailure: left, pass: r.ok === false && /Quota/i.test(r.error) && left.length === 0 };
  console.log('4c', JSON.stringify(out.tests.quota_exceeded));
  await Q.close();
}
// 4d: download then delete immediately (does the in-flight download survive removal of the OPFS entry?)
{
  const D = await open(true);
  const run = await call(D, 'pipeline', { rows: 1_000_000, chunkRows: 50_000, runId: 'race1' });
  const [dl] = await Promise.all([D.waitForEvent('download', { timeout: 60000 }), D.evaluate(() => window.H.downloadOpfs('race1.part', 'race.csv'))]);
  const cleanup = await call(D, 'cleanupOrphans');          // delete right away, before the download is saved
  const f = path.join(ROOT, '.cache', 'dl', `race-${which}.csv`); let saved = null, failure = null;
  try { await dl.saveAs(f); failure = await dl.failure(); saved = fs.existsSync(f) ? { size: fs.statSync(f).size, crcOk: crcFile(f) === run.crc32, sizeOk: fs.statSync(f).size === run.bytes } : null; } catch (e) { failure = String(e).slice(0, 200); }
  out.tests.download_then_delete = { expected: { bytes: run.bytes, crc32: run.crc32 }, cleanup, downloadFailure: failure, saved, stagingAfter: await call(D, 'listStaging') };
  console.log('4d', JSON.stringify(out.tests.download_then_delete));
  await D.close();
}
await ctx.close(); if (browser) await browser.close().catch(() => {}); await srv.close();
save('s4-' + which, out);
