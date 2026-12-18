// Large run benchmark with integrity check. node tests/bench/bench.mjs <rows> [chrome|firefox]
// Needs a build whose limits allow <rows> (see docs/PERFORMANCE_BENCHMARKS.md). Prints one JSON line.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium, firefox } from '@playwright/test';
import { startServer } from '../../scripts/serve.mjs';

const run = promisify(execFile);
const APP = path.resolve(import.meta.dirname, '..', '..');
const PY = process.env.TDG_PYTHON ?? path.resolve(APP, '..', 'phase0', '.venv', 'Scripts', 'python.exe');
const rows = Number(process.argv[2]);
const browserName = process.argv[3] ?? 'chrome';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tdg-bench-'));
const profile = path.join(work, 'profile');

/** Working set of every process of this browser profile, in MB (Windows). */
async function memoryMb() {
  const cmd = `(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(chrome|firefox)' -and $_.CommandLine -like '*${path.basename(work)}*' } | Measure-Object WorkingSetSize -Sum).Sum`;
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-Command', cmd]);
  return Math.round(Number(stdout.trim() || 0) / 1048576);
}

const server = await startServer();
let context;
try {
  const type = browserName === 'firefox' ? firefox : chromium;
  context = await type.launchPersistentContext(profile, { ...(browserName === 'chrome' ? { channel: 'chrome' } : {}), acceptDownloads: true, downloadsPath: path.join(work, 'dl') });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.addInitScript(() => { delete window.showSaveFilePicker; });
  await page.goto(server.origin + '/generator/');
  await page.getByTestId('engine-status').filter({ hasText: 'Engine ready' }).waitFor({ timeout: 150_000 });
  await page.fill('#table-rows', String(rows));
  await page.getByTestId('preview').waitFor();
  // The app's own schema export is the spec the native run uses.
  const saved = page.waitForEvent('download');
  await page.getByTestId('save-schema').click();
  const schema = JSON.parse(fs.readFileSync(await (await saved).path(), 'utf8'));
  const baseline = await memoryMb();
  let peak = baseline;
  let sampling = true;
  const sampler = (async () => { while (sampling) { peak = Math.max(peak, await memoryMb()); await new Promise((r) => setTimeout(r, 2000)); } })();
  const t0 = Date.now();
  const dl = page.waitForEvent('download', { timeout: 900_000 });
  await page.getByTestId('generate').click();
  const download = await dl;
  const file = await download.path();
  const wallSeconds = (Date.now() - t0) / 1000;
  sampling = false;
  await sampler;
  const appCrc = await page.getByTestId('crc32').innerText();

  const spec = path.join(work, 'spec.json');
  fs.writeFileSync(spec, JSON.stringify(schema.spec));
  const [native, check] = await Promise.all([
    run(PY, ['-I', 'tests/py/emit.py', spec], { cwd: APP, maxBuffer: 1 << 26 }).then((r) => JSON.parse(r.stdout.trim().split('\n').pop())),
    run(PY, ['-I', 'tests/bench/verify_large.py', file, String(rows)], { cwd: APP, maxBuffer: 1 << 26 }).then((r) => JSON.parse(r.stdout)),
  ]);
  const ok = check.ok && check.crc32 === native.crc32 && check.bytes === native.bytes && parseInt(appCrc, 16) === native.crc32;
  console.log(JSON.stringify({ browser: browserName, rows, bytes: check.bytes, wallSeconds, rowsPerSecond: Math.round(rows / wallSeconds), baselineMb: baseline, peakMb: peak, identicalToNative: ok, check }));
  process.exitCode = ok ? 0 : 1;
} finally {
  await context?.close();
  await server.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
}
