import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const machine = () => ({
  cpu: os.cpus()[0].model.trim(), logicalCores: os.cpus().length, ramGB: +(os.totalmem() / 2 ** 30).toFixed(1),
  freeRamGBAtStart: +(os.freemem() / 2 ** 30).toFixed(1), os: `${os.type()} ${os.release()}`, node: process.version,
});
export async function launch(name, extra = {}) {
  const args = { headless: true, ...extra };
  if (name === 'chrome') return chromium.launch({ channel: 'chrome', ...args, args: ['--enable-precise-memory-info'] });
  if (name === 'chromium-bundled') return chromium.launch({ ...args, args: ['--enable-precise-memory-info'] });
  if (name === 'firefox') return firefox.launch(args);
  if (name === 'webkit') return webkit.launch(args);
  throw new Error('unknown browser ' + name);
}
export function save(name, data) {
  fs.mkdirSync(path.join(ROOT, 'results'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'results', name + '.json'), JSON.stringify(data, null, 2));
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function bootPage(page, origin, bootArgs) {
  await page.goto(origin + '/index.html');
  await page.waitForFunction('window.HREADY === true');
  await page.evaluate(() => window.H.start('/worker.js'));
  const t = Date.now();
  const timings = await page.evaluate(a => window.H.call('boot', a), bootArgs);
  timings.wall_ms_from_boot_call = Date.now() - t;
  return timings;
}
export const std = origin => ({
  indexURL: origin + '/runtime/', packages: ['numpy', 'pandas', 'pyarrow', 'tzdata'],
  wheels: [], pyFiles: [],
});

import { execFile } from 'node:child_process';
export function procMem(browserName) {
  const flt = browserName === 'chrome' ? "$_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*playwright*'"
    : browserName === 'firefox' ? "$_.Name -eq 'firefox.exe' -and $_.ExecutablePath -like '*ms-playwright*'"
    : "$_.ExecutablePath -like '*ms-playwright*webkit*'";
  const cmd = `Get-CimInstance Win32_Process | Where-Object { ${flt} } | Measure-Object -Property WorkingSetSize,PrivatePageCount -Sum | ForEach-Object { '{0}:{1}:{2}' -f $_.Property,$_.Sum,$_.Count } `;
  return new Promise(res => execFile('powershell', ['-NoProfile', '-Command', cmd], { windowsHide: true }, (e, out) => {
    const m = {}; for (const line of String(out).trim().split(/\r?\n/)) { const [k, v] = line.split(':'); if (k) m[k] = +v; }
    res({ workingSetMB: Math.round((m.WorkingSetSize || 0) / 2 ** 20), privateMB: Math.round((m.PrivatePageCount || 0) / 2 ** 20) });
  }));
}
export function sampler(browserName, everyMs = 1500) {
  const s = { samples: [], peakWS: 0, peakPrivate: 0 }; let stop = false;
  const loop = (async () => { while (!stop) { const m = await procMem(browserName); s.samples.push(m); s.peakWS = Math.max(s.peakWS, m.workingSetMB); s.peakPrivate = Math.max(s.peakPrivate, m.privateMB); await sleep(everyMs); } })();
  return { async stop() { stop = true; await loop; return s; } };
}
