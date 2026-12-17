import type { TSpec } from './schema';

export interface IOutputFile {
  fileName: string;
  mime: string;
  ext: string;
  zip: boolean;
}

/** Name and type of the file a run produces: the table file itself for one table, a ZIP for several. */
export function outputFile(spec: TSpec): IOutputFile {
  const csv = spec.format === 'csv';
  if (spec.tables.length === 1) {
    const ext = csv ? 'csv' : 'json';
    return { fileName: `${spec.tables[0]?.name ?? 'data'}.${ext}`, mime: csv ? 'text/csv' : 'application/json', ext, zip: false };
  }
  return { fileName: `test-data-${spec.format}.zip`, mime: 'application/zip', ext: 'zip', zip: true };
}
