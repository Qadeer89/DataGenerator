// S6: what CSP does Pyodide need? Page and worker headers varied independently.
import { startServer } from './server.mjs';
import { launch, save } from './lib.mjs';
const BASE = "default-src 'self'; worker-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'";
const PAGE = BASE + "; script-src 'self' 'wasm-unsafe-eval'";
const V = {
  'W0 worker has NO csp header (page strict)': { csp: PAGE, noWorkerCsp: true },
  'W1 worker strict: wasm-unsafe-eval only': { csp: PAGE, workerCsp: PAGE },
  'W2 worker strict + unsafe-eval': { csp: PAGE, workerCsp: BASE + "; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'" },
  'W3 worker strict WITHOUT wasm-unsafe-eval': { csp: PAGE, workerCsp: BASE + "; script-src 'self'" },
};
const out = {};
for (const b of ['chrome', 'firefox', 'webkit']) {
  out[b] = {};
  for (const [name, v] of Object.entries(V)) {
    const browser = await launch(b); const srv = await startServer({ immutable: true, csp: v.csp, workerCsp: v.workerCsp, noWorkerCsp: v.noWorkerCsp, mounts: {} });
    if (v.noWorkerCsp) { /* serve worker.js without any CSP header */ }
    const page = await (await browser.newContext()).newPage(); const res = { consoleErrors: [] };
    page.on('console', m => { if (m.type() === 'error') res.consoleErrors.push(m.text().slice(0, 160)); });
    try {
      await page.goto(srv.origin + '/index.html'); await page.waitForFunction('window.HREADY === true', null, { timeout: 10000 });
      await page.evaluate(() => window.H.start('/worker.js'));
      const boot = await Promise.race([page.evaluate(a => window.H.call('boot', a), { indexURL: srv.origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'], wheels: [], pyFiles: ['/py/gen.py', '/py/pipe.py'] }), new Promise((_, rej) => setTimeout(() => rej(new Error('boot timeout 60s')), 60000))]);
      res.boot = 'OK ' + boot.total_ms + 'ms';
      const run = await page.evaluate(() => window.H.call('pipeline', { rows: 20000, chunkRows: 10000, runId: 's6', sink: 'null', holdLock: false }));
      res.pipelineOk = run.ok;
      res.probe = await page.evaluate(() => window.H.call('cspProbe'));
    } catch (e) { res.boot = 'FAILED: ' + String(e).slice(0, 220); }
    try { res.workerViolations = await page.evaluate(() => window.H.call('violations')); } catch { res.workerViolations = 'n/a'; }
    res.pageViolations = await page.evaluate(() => window.VIOL).catch(() => 'n/a');
    out[b][name] = res; console.log(b, name, '->', res.boot, '| probe', JSON.stringify(res.probe || {}).slice(0, 200), '| wviol', Array.isArray(res.workerViolations) ? res.workerViolations.length : res.workerViolations);
    await browser.close(); await srv.close();
  }
}
save('s6', out);
