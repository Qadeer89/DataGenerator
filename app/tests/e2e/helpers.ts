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

export async function setRowsAndFormat(page: Page, rows: number, format: string) {
  await page.fill('#table-rows', String(rows));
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

export interface INativeTable { name: string; file: string; rows: number; crc32: number; bytes: number }

/** Native CPython reference of the same spec (same module as in the browser). Writes table files to outDir when given. */
export function nativeReference(spec: object, outDir?: string): { crc32: number; bytes: number; tables: INativeTable[] } {
  const f = path.join(os.tmpdir(), `tdg-spec-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(f, JSON.stringify(spec));
  try {
    return JSON.parse(execFileSync(PY, ['-I', 'tests/py/emit.py', f, ...(outDir ? [outDir] : [])], { cwd: APP, maxBuffer: 1 << 26 }).toString().trim().split('\n').pop() as string);
  } finally { fs.rmSync(f, { force: true }); }
}

export function verifyFk(zipPath: string): { ok: boolean; report: Record<string, unknown> } {
  try {
    const out = execFileSync(PY, ['-I', 'tests/verify_fk.py', zipPath], { cwd: APP, maxBuffer: 1 << 26 }).toString().trim();
    return { ok: true, report: JSON.parse(out.split('\n').pop() as string) };
  } catch (e) {
    const err = e as { stdout?: Buffer };
    return { ok: false, report: JSON.parse(String(err.stdout ?? '{}').trim().split('\n').pop() || '{}') };
  }
}

export async function selectTable(page: Page, name: string) {
  await page.getByTestId(`tab-${name}`).click();
}

export function verifyFormat(kind: string, file: string, rows?: number, refFile?: string): { ok: boolean; report: Record<string, unknown> } {
  try {
    const out = execFileSync(PY, ['-I', 'tests/verify_formats.py', kind, file, rows === undefined ? '-' : String(rows), ...(refFile ? [refFile] : [])], { cwd: APP, maxBuffer: 1 << 26 }).toString().trim();
    return { ok: true, report: JSON.parse(out.split('\n').pop() as string) };
  } catch (e) {
    const err = e as { stdout?: Buffer; stderr?: Buffer };
    return { ok: false, report: { stdout: String(err.stdout ?? ''), stderr: String(err.stderr ?? '').slice(-400) } };
  }
}

export async function chooseFormat(page: Page, format: string, extra: Record<string, string> = {}) {
  await page.selectOption('#format', format);
  for (const [sel, val] of Object.entries(extra)) await page.selectOption(sel, val);
}
