import { FORMATS } from './formats';
import { safeBaseName } from './safe-name';
import type { TSpec } from './schema';

export interface IOutputFile {
  fileName: string;
  mime: string;
  ext: string;
  zip: boolean;
}

/** Name and type of the file a run produces: the table file itself for one table, a ZIP for several. */
export function outputFile(spec: TSpec): IOutputFile {
  const info = FORMATS[spec.format];
  if (spec.tables.length === 1) return { fileName: `${safeBaseName(spec.tables[0]?.name ?? 'data')}.${info.ext}`, mime: info.mime, ext: info.ext, zip: false };
  return { fileName: `test-data-${spec.format}.zip`, mime: 'application/zip', ext: 'zip', zip: true };
}
