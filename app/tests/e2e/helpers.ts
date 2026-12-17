import { expect, type Page, type Download } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const APP = path.resolve(import.meta.dirname, '..', '..');
const PY = process.env.TDG_PYTHON ?? path.resolve(APP, '..', 'phase0', '.venv', 'Scripts', 'python.exe');

export interface IWatch { requests: { url: string; method: string; body: string }[]; errors: string[] }

/** Records every request (with body) and every console error / page error. */
export function watch(page: Page): IWatch {
  const w: IWatch = { requests: [], errors: [] };
  page.on('request', (r) => w.requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }));
  page.on('console', (m) => { if (m.type() === 'error') w.errors.push(m.text()); });
  page.on('pageerror', (e) => w.errors.push(String(e)));
  return w;
}

export async function openGenerator(page: Page) {
  await page.goto('/generator/');
  await expect(page.getByTestId('engine-status')).toContainText('Engine ready', { timeout: 150_000 });
  await expect(page.getByTestId('preview')).toBeVisible({ timeout: 30_000 });
}

export async function setRowsAndFormat(page: Page, rows: number, format: 'csv' | 'json') {
  await page.fill('#rows', String(rows));
  await page.selectOption('#format', format);
}

export async function generate(page: Page): Promise<{ download: Download; file: Buffer }> {
  const dl = page.waitForEvent('download', { timeout: 170_000 });
  await page.getByTestId('generate').click();
  const download = await dl;
  const p = await download.path();
  return { download, file: fs.readFileSync(p) };
}

export const crc32 = (b: Buffer) => zlib.crc32(b);

/** Native CPython reference of the same spec (same module as in the browser). */
export function nativeReference(spec: object): { crc32: number; bytes: number; sha256: string } {
  const f = path.join(os.tmpdir(), `tdg-spec-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(f, JSON.stringify(spec));
  try {
    return JSON.parse(execFileSync(PY, ['-I', 'tests/py/emit.py', f], { cwd: APP, maxBuffer: 1 << 26 }).toString().trim().split('\n').pop() as string);
  } finally { fs.rmSync(f, { force: true }); }
}
