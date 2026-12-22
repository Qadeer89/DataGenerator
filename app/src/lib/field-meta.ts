import type { TField, TFieldType, TTable } from './schema';
import { isKeyField } from './schema-checks';

export interface IFieldMeta {
  label: string;
  group: 'Basic' | 'Personal' | 'Address' | 'Text and web' | 'Relations';
  hint: string;
}

export const FIELD_GROUPS = ['Basic', 'Personal', 'Address', 'Text and web', 'Relations'] as const;

export const FIELD_META: Record<TFieldType, IFieldMeta> = {
  sequence: { label: 'Sequence (1, 2, 3...)', group: 'Basic', hint: 'Counts up by a fixed step. Always unique, so other tables can point at it.' },
  integer: { label: 'Integer', group: 'Basic', hint: 'Whole number between min and max, with an optional distribution.' },
  float: { label: 'Decimal number', group: 'Basic', hint: 'Number with a fixed count of decimals, with an optional distribution.' },
  boolean: { label: 'Boolean', group: 'Basic', hint: 'true or false with a chosen probability.' },
  date: { label: 'Date', group: 'Basic', hint: 'A date between two dates, or a bounded gap after another date field.' },
  datetime: { label: 'Date and time', group: 'Basic', hint: 'A timestamp (UTC, no time zone) between two moments.' },
  uuid: { label: 'UUID v4', group: 'Basic', hint: 'Random identifier, practically unique. Can be a key.' },
  enum: { label: 'Pick from list', group: 'Basic', hint: 'One of your allowed values, evenly or with weights.' },
  pattern: { label: 'Pattern (codes, SKUs)', group: 'Basic', hint: 'Build values like ORD-{n:6} or {A:3}-{d:4}. Add {n} to make it unique.' },
  first_name: { label: 'First name', group: 'Personal', hint: 'From a built-in list of names.' },
  last_name: { label: 'Last name', group: 'Personal', hint: 'From a built-in list of names.' },
  full_name: { label: 'Full name', group: 'Personal', hint: 'First and last name.' },
  email: { label: 'Email', group: 'Personal', hint: 'Uses reserved example domains, never a real mailbox. Can be built from the name fields of the same row.' },
  username: { label: 'Username', group: 'Personal', hint: 'Like ali.k42. Unique option appends the row number. Can be built from the name fields of the same row.' },
  phone: { label: 'Phone', group: 'Personal', hint: 'Fictional 555-01xx style numbers.' },
  company: { label: 'Company', group: 'Personal', hint: 'Made-up company names.' },
  job_title: { label: 'Job title', group: 'Personal', hint: 'From a built-in list.' },
  street_address: { label: 'Street address', group: 'Address', hint: 'Number, street name and suffix.' },
  city: { label: 'City', group: 'Address', hint: 'From a built-in list of cities.' },
  country: { label: 'Country', group: 'Address', hint: 'From a built-in list of countries.' },
  postal_code: { label: 'Postal code', group: 'Address', hint: 'Five digits.' },
  url: { label: 'URL', group: 'Text and web', hint: 'https links on example.com subdomains only.' },
  ipv4: { label: 'IPv4 address', group: 'Text and web', hint: 'Documentation ranges (192.0.2.x, 198.51.100.x, 203.0.113.x) that are never routed.' },
  sentence: { label: 'Sentence', group: 'Text and web', hint: 'Short filler sentence from a small word list.' },
  reference: { label: 'Reference to another table', group: 'Relations', hint: 'Foreign key: always a value that exists in the other table.' },
  lookup: { label: 'Copy from referenced row', group: 'Relations', hint: 'Takes a column from the row a reference field points at.' },
};

/** Types that offer a "Unique values" switch. */
export const UNIQUE_CAPABLE: ReadonlySet<TFieldType> = new Set(['integer', 'email', 'username', 'pattern']);

const common = { nullable: false, nullProbability: 0, guard: 'default' as const, rules: [] as TField['rules'] };

export function makeField(type: TFieldType, id: number, name: string): TField {
  const b = { id, name, ...common };
  switch (type) {
    case 'sequence': return { ...b, type, start: 1, step: 1 };
    case 'integer': return { ...b, type, min: 0, max: 1000, unique: false, distribution: 'uniform', skew: 2 };
    case 'float': return { ...b, type, min: 0, max: 1000, decimals: 2, distribution: 'uniform', skew: 2 };
    case 'boolean': return { ...b, type, trueProbability: 0.5 };
    case 'date': return { ...b, type, min: '2000-01-01', max: '2024-12-31', after: null };
    case 'datetime': return { ...b, type, min: '2020-01-01T00:00:00', max: '2024-12-31T23:59:59' };
    case 'enum': return { ...b, type, values: ['active', 'pending', 'closed'] };
    case 'email': return { ...b, type, unique: false, nameFrom: null };
    case 'username': return { ...b, type, unique: false, nameFrom: null };
    case 'phone': return { ...b, type, phoneFormat: 'national' };
    case 'sentence': return { ...b, type, minWords: 4, maxWords: 10 };
    case 'pattern': return { ...b, type, pattern: 'ORD-{n:6}', unique: true };
    case 'reference': return { ...b, type, table: 0, field: 0, skew: 1 };
    case 'lookup': return { ...b, type, via: 0, field: 0 };
    case 'uuid': case 'first_name': case 'last_name': case 'full_name': case 'company': case 'job_title': case 'street_address': case 'city': case 'country': case 'postal_code': case 'url': case 'ipv4':
      return { ...b, type };
  }
}

/** Change the type of a field but keep its id, name and null settings. */
export function retype(field: TField, type: TFieldType): TField {
  const fresh = makeField(type, field.id, field.name);
  return { ...fresh, nullable: field.nullable, nullProbability: field.nullProbability, guard: field.guard } as TField;
}

export function defaultName(type: TFieldType, taken: readonly string[]): string {
  const base = type === 'sequence' ? 'id' : type;
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  if (!lower.has(base)) return base;
  for (let i = 2; ; i++) if (!lower.has(`${base}_${i}`)) return `${base}_${i}`;
}

export type TNameFrom = { first: number; last: number } | { full: number };

/** Name fields an email or username can be built from, taken from the fields listed above it. */
export function suggestNameFrom(earlier: readonly TField[]): TNameFrom | null {
  const first = earlier.find((f) => f.type === 'first_name');
  const last = earlier.find((f) => f.type === 'last_name');
  if (first && last) return { first: first.id, last: last.id };
  const full = earlier.find((f) => f.type === 'full_name');
  return full ? { full: full.id } : null;
}

/** First key field of another table, used to prefill a new reference field. */
export function firstReferenceTarget(tables: readonly TTable[], currentId: number): { table: number; field: number } | null {
  for (const t of tables) {
    if (t.id === currentId) continue;
    const k = t.fields.find((f) => isKeyField(f) && !f.nullable);
    if (k) return { table: t.id, field: k.id };
  }
  return null;
}

export const DEFAULT_FIELDS: TField[] = [
  makeField('sequence', 1, 'id'),
  makeField('first_name', 2, 'first_name'),
  makeField('last_name', 3, 'last_name'),
  { ...makeField('email', 4, 'email'), unique: true, nameFrom: { first: 2, last: 3 } } as TField,
  makeField('phone', 5, 'phone'),
  makeField('city', 6, 'city'),
  makeField('date', 7, 'signup_date'),
  makeField('boolean', 8, 'is_active'),
];
