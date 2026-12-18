import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CSP, SECURITY_HEADERS } from '../../scripts/security-headers.mjs';
import { chunkByteBudget, CHUNK, nextChunkRows } from '../../src/lib/chunking';
import { EngineClient, WorkerStalledError } from '../../src/lib/engine-client';
import { toSpec } from '../../src/lib/examples';
import { makeField } from '../../src/lib/field-meta';
import { safeBaseName } from '../../src/lib/safe-name';
import { importSchema } from '../../src/lib/schema-file';
import { validateSpec, type TSpec } from '../../src/lib/schema';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const table = (name: string, fieldName = 'city', rows = 10) => toSpec(1, 'csv', [{ id: 1, name, rows, fields: [makeField('city', 1, fieldName)] }]);
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : [path.join(dir, d.name)]));

describe('no dynamic code or HTML injection sinks in our own source', () => {
  const banned: [string, RegExp][] = [
    ['eval', /(?<![\w.])eval\s*\(/], ['new Function', /new\s+Function\s*\(/], ['innerHTML', /\.(inner|outer)HTML\b|insertAdjacentHTML/],
    ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/], ['document.write', /document\.write/],
    ['python exec/eval', /(?<![\w.])(exec|eval|compile|__import__)\s*\(/], ['pandas query/eval', /\.(query|eval)\s*\(/],
    ['pickle', /\bimport\s+pickle\b/],
  ];
  const sources = [...files(path.join(ROOT, 'src')), ...files(path.join(ROOT, 'public', 'py'))].filter((f) => /\.(ts|tsx|astro|py)$/.test(f));
  it.each(banned)('has no %s', (_name, re) => {
    expect(sources.length).toBeGreaterThan(20);
    expect(sources.filter((f) => re.test(fs.readFileSync(f, 'utf8')))).toEqual([]);
  });
});

describe('response headers', () => {
  it('match the security plan', () => {
    for (const d of ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'"]) expect(CSP).toContain(d);
    expect(CSP).not.toMatch(/'unsafe-inline'|'unsafe-eval'|https?:|\*/);
    expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff');
    expect(SECURITY_HEADERS['X-Frame-Options']).toBe('DENY');
  });
});

describe('vendored runtime', () => {
  const dir = path.join(ROOT, 'public', 'runtime');
  it.skipIf(!fs.existsSync(dir))('matches the sha256 manifest', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { files: { file: string; sha256: string }[] };
    for (const f of manifest.files) expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f.file))).digest('hex'), f.file).toBe(f.sha256);
  });
});

describe('hostile names and imports', () => {
  it('rejects names that are unsafe as object keys, and path-like names', () => {
    for (const n of ['__proto__', 'constructor', 'Prototype', '../x', 'a/b', 'a\\b', 'a.b', '<img>', 'x'.repeat(64), '']) {
      expect(validateSpec(table(n)).ok, `table ${n}`).toBe(false);
      expect(validateSpec(table('t', n)).ok, `field ${n}`).toBe(false);
    }
  });
  it('gives Windows device names a safe file name', () => {
    expect(['CON', 'nul', 'com1', 'LPT9'].map(safeBaseName)).toEqual(['CON-table', 'nul-table', 'com1-table', 'LPT9-table']);
    expect(['console', 'customers', 'con_'].map(safeBaseName)).toEqual(['console', 'customers', 'con_']);
  });
  it('does not pollute prototypes and refuses unknown or huge input', () => {
    const good = JSON.stringify(table('t'));
    for (const bad of [
      good.replace('{', '{"__proto__":{"polluted":1},'), good.replace('"fields":[{', '"fields":[{"__proto__":{"polluted":1},'), good.replace('{', '{"constructor":{"prototype":{"polluted":1}},'),
      '['.repeat(100_000), '{"a":'.repeat(50_000), ' '.repeat(2_000_000), '"x"', 'null', 'PK\u0003\u0004',
    ]) expect(importSchema(bad, '2.0.0', 'x').ok, bad.slice(0, 40)).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('rejects requests that would exhaust the device', () => {
    expect(validateSpec(table('t', 'city', 1e12)).ok).toBe(false);
    const many = { ...(table('t') as TSpec), tables: Array.from({ length: 11 }, (_, i) => ({ id: i + 1, name: `t${i}`, rows: 10, fields: [makeField('city', 1, 'c')] })) };
    expect(validateSpec(many).ok).toBe(false);
  });
});

describe('adaptive chunk size', () => {
  it('starts small, grows at most 2x, and respects bytes, time and width', () => {
    expect(nextChunkRows(null, 10, 8)).toBe(CHUNK.first);
    expect(nextChunkRows({ rows: 2000, bytes: 200_000, ms: 10 }, 10, 8)).toBe(4000);
    expect(nextChunkRows({ rows: 40_000, bytes: 4_000_000, ms: 100 }, 10, 8)).toBe(CHUNK.max);
    expect(nextChunkRows({ rows: 10_000, bytes: 100 * 1048576, ms: 100 }, 10, 8)).toBe(Math.floor((12 * 1048576 * 10_000) / (100 * 1048576)));
    expect(nextChunkRows({ rows: 10_000, bytes: 1_000_000, ms: 30_000 }, 10, 8)).toBe(CHUNK.min);
    expect(nextChunkRows({ rows: 16_000, bytes: 1000, ms: 1 }, 50, 8)).toBe(16_000);
    expect(nextChunkRows({ rows: 4000, bytes: 1000, ms: 1 }, 50, 2)).toBe(4000);
    expect(chunkByteBudget(2)).toBeLessThan(chunkByteBudget(undefined));
    expect(chunkByteBudget(undefined)).toBeLessThan(chunkByteBudget(8));
  });
});

describe('worker stall watchdog', () => {
  class FakeWorker {
    static last: FakeWorker;
    terminated = false;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror = null;
    constructor() { FakeWorker.last = this; }
    postMessage() {}
    terminate() { this.terminated = true; }
    reply(data: unknown) { this.onmessage?.({ data }); }
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  const start = () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    const client = new EngineClient();
    const run = client.startRun(table('t') as TSpec, { kind: 'blob' }, () => {});
    const outcome = run.done.then((r) => r.status, (e: unknown) => e);
    return { id: run.id, outcome };
  };

  it('terminates a silent worker after 30 s', async () => {
    const { outcome } = start();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await outcome).toBeInstanceOf(WorkerStalledError);
    expect(FakeWorker.last.terminated).toBe(true);
  });
  it('keeps a worker that reports progress, and allows a slow final flush', async () => {
    const { id, outcome } = start();
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(29_000);
      FakeWorker.last.reply({ type: 'progress', id, rows: i, total: 10, bytes: 1, elapsedMs: 1 });
    }
    FakeWorker.last.reply({ type: 'finalizing', id });
    await vi.advanceTimersByTimeAsync(200_000);
    expect(FakeWorker.last.terminated).toBe(false);
    FakeWorker.last.reply({ type: 'cancelled', id });
    expect(await outcome).toBe('cancelled');
    await vi.advanceTimersByTimeAsync(600_000);
    expect(FakeWorker.last.terminated).toBe(false);
  });
});
