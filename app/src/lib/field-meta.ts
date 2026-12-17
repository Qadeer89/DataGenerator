import type { TField, TFieldType } from './schema';

export interface IFieldMeta {
  label: string;
  group: 'Basic' | 'Personal' | 'Address';
  hint: string;
}

export const FIELD_META: Record<TFieldType, IFieldMeta> = {
  sequence: { label: 'Sequence (1, 2, 3...)', group: 'Basic', hint: 'Counts up by a fixed step. Always unique.' },
  integer: { label: 'Integer', group: 'Basic', hint: 'Whole number between min and max.' },
  float: { label: 'Decimal number', group: 'Basic', hint: 'Number with a fixed count of decimals.' },
  boolean: { label: 'Boolean', group: 'Basic', hint: 'true or false with a chosen probability.' },
  date: { label: 'Date', group: 'Basic', hint: 'A date between two dates (YYYY-MM-DD).' },
  uuid: { label: 'UUID v4', group: 'Basic', hint: 'Random identifier, practically unique.' },
  enum: { label: 'Pick from list', group: 'Basic', hint: 'One of your allowed values, chosen evenly.' },
  first_name: { label: 'First name', group: 'Personal', hint: 'From a built-in list of names.' },
  last_name: { label: 'Last name', group: 'Personal', hint: 'From a built-in list of names.' },
  full_name: { label: 'Full name', group: 'Personal', hint: 'First and last name.' },
  email: { label: 'Email', group: 'Personal', hint: 'Uses reserved example domains, never a real mailbox.' },
  phone: { label: 'Phone', group: 'Personal', hint: 'Fictional 555-01xx style numbers.' },
  street_address: { label: 'Street address', group: 'Address', hint: 'Number, street name and suffix.' },
  city: { label: 'City', group: 'Address', hint: 'From a built-in list of cities.' },
  country: { label: 'Country', group: 'Address', hint: 'From a built-in list of countries.' },
  postal_code: { label: 'Postal code', group: 'Address', hint: 'Five digits.' },
};

export const UNIQUE_CAPABLE: ReadonlySet<TFieldType> = new Set(['integer', 'email']);

const common = { nullable: false, nullProbability: 0, guard: 'default' as const };

export function makeField(type: TFieldType, id: number, name: string): TField {
  const b = { id, name, ...common };
  switch (type) {
    case 'sequence': return { ...b, type, start: 1, step: 1 };
    case 'integer': return { ...b, type, min: 0, max: 1000, unique: false };
    case 'float': return { ...b, type, min: 0, max: 1000, decimals: 2 };
    case 'boolean': return { ...b, type, trueProbability: 0.5 };
    case 'date': return { ...b, type, min: '2000-01-01', max: '2024-12-31' };
    case 'enum': return { ...b, type, values: ['active', 'pending', 'closed'] };
    case 'email': return { ...b, type, unique: false };
    case 'phone': return { ...b, type, phoneFormat: 'national' };
    case 'uuid': case 'first_name': case 'last_name': case 'full_name': case 'street_address': case 'city': case 'country': case 'postal_code':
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

export const DEFAULT_FIELDS: TField[] = [
  makeField('sequence', 1, 'id'),
  makeField('first_name', 2, 'first_name'),
  makeField('last_name', 3, 'last_name'),
  { ...makeField('email', 4, 'email'), unique: true } as TField,
  makeField('phone', 5, 'phone'),
  makeField('city', 6, 'city'),
  makeField('date', 7, 'signup_date'),
  makeField('boolean', 8, 'is_active'),
];
