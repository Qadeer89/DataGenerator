import limits from './limits.json' with { type: 'json' };
import { migrateSpec } from './migrate';
import { validateSpec, type TSpec } from './schema';

export const SCHEMA_FORMAT = 'tdg-schema';
export const SCHEMA_VERSION = 1;

export interface ISchemaFile {
  format: typeof SCHEMA_FORMAT;
  schemaVersion: number;
  engineVersion: string;
  streamId: string;
  spec: TSpec;
}

export function exportSchema(spec: TSpec, engineVersion: string, streamId: string): string {
  const file: ISchemaFile = { format: SCHEMA_FORMAT, schemaVersion: SCHEMA_VERSION, engineVersion, streamId, spec };
  return JSON.stringify(file, null, 2) + '\n';
}

export type TImport = { ok: true; spec: TSpec; note: string | null } | { ok: false; error: string };

/** Parse and strictly validate a saved schema. Never evaluates anything; unknown keys are rejected by the zod schema. */
export function importSchema(text: string, currentEngineVersion: string, currentStreamId: string): TImport {
  if (text.length > limits.maxSchemaFileBytes) return { ok: false, error: `Schema files may be at most ${Math.round(limits.maxSchemaFileBytes / 1024)} KB.` };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' };
  }
  if (typeof data !== 'object' || data === null) return { ok: false, error: 'Not a schema file.' };
  const o = data as Record<string, unknown>;
  // Accept a bare spec too (the preview-friendly shape), but a wrapped file is what we write.
  const wrapped = o.format === SCHEMA_FORMAT;
  if (wrapped && o.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: `Unsupported schema version ${String(o.schemaVersion)}.` };
  const raw = migrateSpec(wrapped ? o.spec : data);
  const v = validateSpec(raw);
  if (!v.ok) {
    const first = v.errors.slice(0, 3).map((e) => (e.path ? `${e.path}: ${e.message}` : e.message)).join('; ');
    return { ok: false, error: `The schema is not valid: ${first}` };
  }
  let note: string | null = null;
  if (wrapped && (o.engineVersion !== currentEngineVersion || o.streamId !== currentStreamId)) {
    note = `This schema was saved with engine ${String(o.engineVersion)}. Values can differ from that run if the generator changed.`;
  }
  return { ok: true, spec: v.spec, note };
}
