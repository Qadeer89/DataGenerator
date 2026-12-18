/** Windows treats these as devices, whatever the extension ("CON.csv" cannot be created normally). */
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** File base name for a table. The suffix has a hyphen, which table names cannot contain, so it never collides. */
export const safeBaseName = (name: string): string => (RESERVED.test(name) ? `${name}-table` : name);
