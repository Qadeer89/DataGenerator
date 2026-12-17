import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { startServer } from './server.mjs';
import { launch, save, sampler, ROOT } from './lib.mjs';
const PY = path.join(ROOT, '.venv/Scripts/python.exe'); const DL = path.join(ROOT, '.cache', 'dl'); fs.mkdirSync(DL, { recursive: true });
const crcFile = p => { let c = 0; const fd = fs.openSync(p, 'r'); const buf = Buffer.alloc(1 << 22); let n; while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) c = zlib.crc32(buf.subarray(0, n), c); fs.closeSync(fd); return c; };
const wheel = (m, n) => 'runtime/' + m.extraWheels.find(x => x.name === n).file;
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'runtime', 'manifest.json'), 'utf8'));
const which = process.argv[2] || 'chrome';
let browser, ctx;
if (which === 'chrome') { ctx = await chromium.launchPersistentContext(path.join(ROOT, '.cache', 'playwright_persistent_profile_' + Date.now()), { channel: 'chrome', headless: true, acceptDownloads: true }); }
else { browser = await launch(which); ctx = await browser.newContext({ acceptDownloads: true }); }
const srv = await startServer({ immutable: true }); const page = await ctx.newPage();
await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
await page.evaluate(() => window.H.start('/worker.js'));
await page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [srv.origin + '/' + wheel(manifest, 'xlsxwriter')], pyFiles: ['/py/gen.py', '/py/fmts.py'] });
const out = { browser: which, codecsInWasmPyarrow: JSON.parse(await page.evaluate(() => window.H.call('py', { code: "import sys,json\nsys.path.insert(0,'/home/pyodide')\nimport fmts\njson.dumps(fmts.codecs())" }))), parquet: [], xlsx: [] };
const ROWS = which === 'chrome' ? 1_000_000 : 300_000;
for (const comp of (which === 'chrome' ? ['none', 'snappy', 'zstd', 'gzip'] : ['snappy'])) {
  const id = `pq-${comp}`;
  const r = await page.evaluate(a => window.H.call('parquetRun', a), { rows: ROWS, chunkRows: 50_000, runId: id, compression: comp });
  const entry = { comp, run: r };
  if (r.ok) {
    const p = path.join(DL, `${id}-${which}.parquet`);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.evaluate(n => window.H.downloadOpfs(n + '.part', 'x.parquet'), id)]); await dl.saveAs(p);
    entry.sizeOk = fs.statSync(p).size === r.bytes; entry.crcOk = crcFile(p) === r.crc32;
    entry.validation = JSON.parse(execFileSync(PY, ['scripts/validate_parquet.py', p, String(ROWS)], { cwd: ROOT }).toString().trim().split('\n').pop());
  }
  out.parquet.push(entry); console.log('parquet', comp, JSON.stringify(entry).slice(0, 400));
}
for (const rows of (which === 'chrome' ? [20_000, 100_000] : [20_000])) {
  const t = Date.now(); const heapBefore = (await page.evaluate(() => window.H.call('info'))).wasm_heap_bytes;
  const r = JSON.parse(await page.evaluate(a => window.H.call('py', { code: `import sys, json\nsys.path.insert(0,'/home/pyodide')\nimport fmts\njson.dumps(fmts.xlsx_b64(${a}))` }), rows));
  const heapAfter = (await page.evaluate(() => window.H.call('info'))).wasm_heap_bytes;
  const p = path.join(DL, `xlsx-${rows}-${which}.xlsx`); fs.writeFileSync(p, Buffer.from(r.b64, 'base64'));
  const v = JSON.parse(execFileSync(PY, ['scripts/validate_xlsx.py', p, String(rows)], { cwd: ROOT }).toString().trim().split('\n').pop());
  out.xlsx.push({ rows, seconds: r.seconds, bytes: r.bytes, wasmHeapMBBefore: Math.round(heapBefore / 2 ** 20), wasmHeapMBAfter: Math.round(heapAfter / 2 ** 20), validation: v }); console.log('xlsx', rows, r.seconds, 's', JSON.stringify(v));
}
await ctx.close(); if (browser) await browser.close().catch(() => {}); await srv.close();
save('s5-' + which, out);
