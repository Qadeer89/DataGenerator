// S3: sinks. End to end: Pyodide chunk -> OPFS (sync access handle) -> download from disk -> verify size/CRC/rows. Plus Blob fallback.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { startServer, warmBrotli } from './server.mjs';
import { launch, machine, save, sampler, procMem, ROOT } from './lib.mjs';
import { chromium } from 'playwright';
const PERSIST = process.env.PERSIST === '1';

warmBrotli();
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime', 'manifest.json'), 'utf8'));
const wheel = n => 'runtime/' + manifest.extraWheels.find(x => x.name === n).file;
const b = process.argv[2] || 'chrome';
const PLAN = { chrome: { opfsRows: 6_000_000, blobRows: [1_500_000, 6_000_000] }, firefox: { opfsRows: 1_700_000, blobRows: [1_500_000] }, webkit: { opfsRows: 1_700_000, blobRows: [1_500_000] } }[b];
const DL = path.join(ROOT, '.cache', 'dl'); fs.mkdirSync(DL, { recursive: true });

async function verifyFile(p, expectRows, expectBytes, expectCrc) {
  let crc = 0, nl = 0, size = 0;
  for await (const chunk of fs.createReadStream(p, { highWaterMark: 1 << 22 })) { crc = zlib.crc32(chunk, crc); size += chunk.length; for (let i = chunk.indexOf(10); i !== -1; i = chunk.indexOf(10, i + 1)) nl++; }
  return { size, sizeOk: size === expectBytes, crc32: crc, crcOk: crc === expectCrc, newlines: nl, rowsOk: nl === expectRows + 1 };
}

let browser, ctx;
if (PERSIST) { const dir = path.join(ROOT, '.cache', 'playwright_persistent_profile_' + Date.now()); ctx = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, acceptDownloads: true, args: ['--enable-precise-memory-info'] }); browser = ctx.browser(); }
else { browser = await launch(b); ctx = await browser.newContext({ acceptDownloads: true }); }
const srv = await startServer({ immutable: true });
const page = await ctx.newPage();
const out = { machine: machine(), browser: b, persistentProfile: PERSIST, version: browser ? browser.version() : 'chrome (persistent)', plan: PLAN };
await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
out.mainFeatures = await page.evaluate(() => window.H.mainFeatures());
await page.evaluate(() => window.H.start('/worker.js'));
await page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [], pyFiles: ['/py/gen.py', '/py/pipe.py'] });
out.workerFeatures = await page.evaluate(() => window.H.call('features'));
out.baselineMem = await procMem(b);

// ---- OPFS staging run + download from disk
if (!process.env.SKIP_OPFS) {
  const s = sampler(b);
  const t = Date.now();
  const r = await page.evaluate(a => window.H.call('pipeline', a), { rows: PLAN.opfsRows, chunkRows: 50_000, format: 'csv', runId: 'opfs-main' });
  const mem = await s.stop();
  out.opfs = { run: r, wallSeconds: (Date.now() - t) / 1000, memory: { peakWorkingSetMB: mem.peakWS, peakPrivateMB: mem.peakPrivate, samplesMB: mem.samples.map(x => x.workingSetMB) } };
  if (r.ok) {
    const dlPath = path.join(DL, `opfs-${b}.csv`);
    const t2 = Date.now();
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.evaluate(() => window.H.downloadOpfs('opfs-main.part', 'data.csv'))]);
    await dl.saveAs(dlPath);
    out.opfs.downloadSeconds = (Date.now() - t2) / 1000;
    out.opfs.verify = await verifyFile(dlPath, r.rows, r.bytes, r.crc32);
    out.opfs.downloadedFile = dlPath;
  }
}
// ---- Blob fallback: worker posts chunks, main thread holds them, then Blob + download
out.blob = [];
for (const rows of PLAN.blobRows) {
  const s = sampler(b);
  const t = Date.now();
  const r = await page.evaluate(a => window.H.call('pipeline', a), { rows, chunkRows: 50_000, format: 'csv', runId: 'blob-' + rows, sink: 'post' });
  const bl = await page.evaluate(() => { const parts = window.H.parts.length; return parts; });
  const dlPath = path.join(DL, `blob-${rows}-${b}.csv`);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 180000 }), page.evaluate(() => window.H.downloadParts('blob.csv'))]);
  await dl.saveAs(dlPath);
  const mem = await s.stop();
  out.blob.push({ rows, run: r, partsHeldInMainThread: bl, wallSeconds: (Date.now() - t) / 1000, peakWorkingSetMB: mem.peakWS, peakPrivateMB: mem.peakPrivate, verify: await verifyFile(dlPath, r.rows, r.bytes, r.crc32) });
  fs.rmSync(dlPath, { force: true });
}
out.endMem = await procMem(b);
// cleanup staging (lock is free now)
out.cleanupAfter = await page.evaluate(() => window.H.call('cleanupOrphans')).catch(e => String(e));
save('s3-' + b + (PERSIST ? '-persistent' : ''), out);
if (out.opfs) console.log(b, 'opfs', JSON.stringify(out.opfs.run).slice(0, 300), '\nverify', JSON.stringify(out.opfs.verify), '\npeakWS', out.opfs.memory.peakWorkingSetMB, 'base', out.baselineMem.workingSetMB);
for (const x of out.blob) console.log('blob', x.rows, x.run.ok, 'peakWS', x.peakWorkingSetMB, JSON.stringify(x.verify));
await ctx.close(); if (browser) await browser.close().catch(() => {}); await srv.close();
