import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { startServer } from './server.mjs';
import { launch, save, ROOT } from './lib.mjs';
const out = {};
for (const b of ['chrome', 'firefox']) {
  const browser = await launch(b); const srv = await startServer({ immutable: true });
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true');
  await page.evaluate(() => new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/dist/avro.js'; s.onload = res; s.onerror = () => rej(new Error('load')); document.head.appendChild(s); }));
  const N = 200_000;
  const r = await page.evaluate(async n => { const x = await window.AvroSpike.build(n); window.__blob = x.blob; return { ms: Math.round(x.ms), bytes: x.bytes }; }, N);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(window.__blob); a.download = 'x.avro'; document.body.appendChild(a); a.click(); })]);
  const p = path.join(ROOT, '.cache', 'dl', `avro-${b}.avro`); await dl.saveAs(p);
  const v = execFileSync(path.join(ROOT, '.venv/Scripts/python.exe'), ['-c', `
import fastavro, json
n=0; first=last=None; s=0.0; ids=True
with open(r'${p}','rb') as f:
    rd = fastavro.reader(f); codec = rd.metadata.get('avro.codec'); 
    for r in rd:
        n+=1; first = first or r; last = r; s += r['amount']; ids &= (r['id']==n)
print(json.dumps({'fastavro': fastavro.__version__, 'codec': codec, 'rows': n, 'ids_sequential': ids, 'first': first, 'last_id': last['id'], 'sum_amount': round(s,2)}))`]).toString().trim().split('\n').pop();
  out[b] = { rows: N, build: r, sizeOk: fs.statSync(p).size === r.bytes, rowsPerSec: Math.round(N / r.ms * 1000), validation: JSON.parse(v), pageErrors: errs };
  console.log(b, JSON.stringify(out[b]).slice(0, 700)); await browser.close(); await srv.close();
}
save('s5b-avro', out);
