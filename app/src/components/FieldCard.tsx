import { useState } from 'react';
import { FIELD_TYPES, type TField, type TFieldType, type TTable } from '../lib/schema';
import { FIELD_GROUPS, FIELD_META, UNIQUE_CAPABLE } from '../lib/field-meta';
import { parsePattern, PATTERN_HELP } from '../lib/pattern';
import { isKeyField, type TKind } from '../lib/schema-checks';
import { BTN_ICON, CARD, ERR, INPUT, LABEL } from '../lib/ui';
import { NumInput } from './NumInput';
import { RulesEditor } from './RulesEditor';

interface IFieldCardProps {
  field: TField;
  index: number;
  count: number;
  errors: string[];
  table: TTable;
  tables: TTable[];
  kindOf: (f: TField) => TKind | null;
  onChange: (f: TField) => void;
  onRetype: (t: TFieldType) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const DIST_LABEL = { uniform: 'Even (uniform)', bell: 'Bell curve (centred)', skew_low: 'More small values', skew_high: 'More large values' } as const;

export function FieldCard({ field, index, count, errors, table, tables, kindOf, onChange, onRetype, onMove, onDuplicate, onDelete }: IFieldCardProps) {
  const p = `f${field.id}`;
  const [enumText, setEnumText] = useState(field.type === 'enum' ? field.values.join('\n') : '');
  const [weightText, setWeightText] = useState(field.type === 'enum' && field.weights ? field.weights.join('\n') : '');
  const set = (patch: Record<string, unknown>) => onChange({ ...field, ...patch } as TField);
  const earlier = table.fields.slice(0, index);
  const earlierDates = earlier.filter((f) => kindOf(f) === 'date');
  const earlierRefs = earlier.filter((f) => f.type === 'reference');
  const otherTables = tables.filter((t) => t.id !== table.id && t.fields.some((f) => isKeyField(f) && !f.nullable));
  const isKey = isKeyField(field);

  const distControls = (f: Extract<TField, { type: 'integer' | 'float' }>) => (<>
    <div>
      <label className={LABEL} htmlFor={`${p}-dist`}>Distribution</label>
      <select id={`${p}-dist`} className={INPUT} value={f.distribution} disabled={f.type === 'integer' && f.unique} onChange={(e) => set({ distribution: e.target.value })}>
        {Object.entries(DIST_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </div>
    {(f.distribution === 'skew_low' || f.distribution === 'skew_high') && (
      <div><label className={LABEL} htmlFor={`${p}-skew`}>Strength (2 to 6)</label><NumInput id={`${p}-skew`} value={f.skew} integer min={2} max={6} onCommit={(n) => set({ skew: n })} /></div>
    )}
  </>);

  const refTarget = field.type === 'reference' ? tables.find((t) => t.id === field.table) : undefined;
  const lookupVia = field.type === 'lookup' ? earlierRefs.find((f) => f.id === field.via) : undefined;
  const lookupParent = lookupVia && lookupVia.type === 'reference' ? tables.find((t) => t.id === lookupVia.table) : undefined;
  const patternCheck = field.type === 'pattern' ? parsePattern(field.pattern) : null;

  return (
    <li className={CARD} data-testid={`field-${field.name}`}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[8rem] flex-1">
          <label className={LABEL} htmlFor={`${p}-name`}>Field name</label>
          <input id={`${p}-name`} className={INPUT} value={field.name} maxLength={80} spellCheck={false} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="w-44 max-sm:flex-1">
          <label className={LABEL} htmlFor={`${p}-type`}>Type</label>
          <select id={`${p}-type`} className={INPUT} value={field.type} onChange={(e) => onRetype(e.target.value as TFieldType)}>
            {FIELD_GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {FIELD_TYPES.filter((t) => FIELD_META[t].group === g).map((t) => (
                  <option key={t} value={t}>{FIELD_META[t].label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="flex gap-1" role="group" aria-label={`Actions for ${field.name}`}>
          <button type="button" className={BTN_ICON} onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move ${field.name} up`} title="Move up">↑</button>
          <button type="button" className={BTN_ICON} onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move ${field.name} down`} title="Move down">↓</button>
          <button type="button" className={BTN_ICON} onClick={onDuplicate} aria-label={`Duplicate ${field.name}`} title="Duplicate">⧉</button>
          <button type="button" className={BTN_ICON} onClick={onDelete} disabled={count === 1} aria-label={`Delete ${field.name}`} title="Delete">✕</button>
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-500">{FIELD_META[field.type].hint}{isKey ? ' This field is a key (unique), so other tables can reference it.' : ''}</p>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {field.type === 'sequence' && (<>
          <div><label className={LABEL} htmlFor={`${p}-start`}>Start</label><NumInput id={`${p}-start`} value={field.start} integer onCommit={(n) => set({ start: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-step`}>Step</label><NumInput id={`${p}-step`} value={field.step} integer onCommit={(n) => set({ step: n })} /></div>
        </>)}
        {field.type === 'integer' && (<>
          <div><label className={LABEL} htmlFor={`${p}-min`}>Min</label><NumInput id={`${p}-min`} value={field.min} integer onCommit={(n) => set({ min: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-max`}>Max</label><NumInput id={`${p}-max`} value={field.max} integer onCommit={(n) => set({ max: n })} /></div>
          {distControls(field)}
        </>)}
        {field.type === 'float' && (<>
          <div><label className={LABEL} htmlFor={`${p}-min`}>Min</label><NumInput id={`${p}-min`} value={field.min} onCommit={(n) => set({ min: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-max`}>Max</label><NumInput id={`${p}-max`} value={field.max} onCommit={(n) => set({ max: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-dec`}>Decimals</label><NumInput id={`${p}-dec`} value={field.decimals} integer min={0} max={8} onCommit={(n) => set({ decimals: n })} /></div>
          {distControls(field)}
        </>)}
        {field.type === 'boolean' && (
          <div><label className={LABEL} htmlFor={`${p}-p`}>Chance of true (0 to 1)</label><NumInput id={`${p}-p`} value={field.trueProbability} min={0} max={1} step={0.05} onCommit={(n) => set({ trueProbability: n })} /></div>
        )}
        {field.type === 'date' && (<>
          <div><label className={LABEL} htmlFor={`${p}-dmin`}>Earliest</label><input id={`${p}-dmin`} className={INPUT} type="date" value={field.min} disabled={!!field.after} onChange={(e) => set({ min: e.target.value })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-dmax`}>Latest</label><input id={`${p}-dmax`} className={INPUT} type="date" value={field.max} disabled={!!field.after} onChange={(e) => set({ max: e.target.value })} /></div>
          <div className="col-span-2 sm:col-span-4">
            <label className="inline-flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!field.after} disabled={earlierDates.length === 0 && !field.after}
                onChange={(e) => set({ after: e.target.checked ? { field: earlierDates[0]?.id ?? 0, maxGapDays: 30 } : null })} />
              Always on or after another date field
            </label>
            {earlierDates.length === 0 && !field.after && <span className="ml-2 text-xs text-slate-500">Put a date field above this one first.</span>}
          </div>
          {field.after && (<>
            <div>
              <label className={LABEL} htmlFor={`${p}-aft`}>After field</label>
              <select id={`${p}-aft`} className={INPUT} value={field.after.field} onChange={(e) => set({ after: { ...field.after, field: Number(e.target.value) } })}>
                {!earlierDates.some((f) => f.id === field.after?.field) && <option value={field.after.field}>(choose)</option>}
                {earlierDates.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </div>
            <div><label className={LABEL} htmlFor={`${p}-gap`}>At most this many days later</label><NumInput id={`${p}-gap`} value={field.after.maxGapDays} integer min={0} max={36500} onCommit={(n) => set({ after: { ...field.after, maxGapDays: n } })} /></div>
          </>)}
        </>)}
        {field.type === 'datetime' && (<>
          <div><label className={LABEL} htmlFor={`${p}-tmin`}>Earliest</label><input id={`${p}-tmin`} className={INPUT} type="datetime-local" step={1} value={field.min} onChange={(e) => set({ min: e.target.value })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-tmax`}>Latest</label><input id={`${p}-tmax`} className={INPUT} type="datetime-local" step={1} value={field.max} onChange={(e) => set({ max: e.target.value })} /></div>
        </>)}
        {field.type === 'phone' && (
          <div className="col-span-2">
            <label className={LABEL} htmlFor={`${p}-pf`}>Format</label>
            <select id={`${p}-pf`} className={INPUT} value={field.phoneFormat} onChange={(e) => set({ phoneFormat: e.target.value })}>
              <option value="national">(212) 555-0142</option>
              <option value="international">+1 212 555 0142</option>
              <option value="digits">2125550142</option>
            </select>
          </div>
        )}
        {field.type === 'sentence' && (<>
          <div><label className={LABEL} htmlFor={`${p}-minw`}>Min words</label><NumInput id={`${p}-minw`} value={field.minWords} integer min={1} max={30} onCommit={(n) => set({ minWords: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-maxw`}>Max words</label><NumInput id={`${p}-maxw`} value={field.maxWords} integer min={1} max={30} onCommit={(n) => set({ maxWords: n })} /></div>
        </>)}
        {field.type === 'pattern' && (
          <div className="col-span-2 sm:col-span-4">
            <label className={LABEL} htmlFor={`${p}-pat`}>Pattern</label>
            <input id={`${p}-pat`} className={`${INPUT} font-mono`} value={field.pattern} spellCheck={false} maxLength={300} onChange={(e) => set({ pattern: e.target.value })} />
            <p className="mt-1 text-xs text-slate-500">{PATTERN_HELP}</p>
            {patternCheck && !patternCheck.ok && <p className={ERR} role="alert">{patternCheck.error}</p>}
          </div>
        )}
        {field.type === 'enum' && (<>
          <div className="col-span-2">
            <label className={LABEL} htmlFor={`${p}-vals`}>Allowed values (one per line)</label>
            <textarea id={`${p}-vals`} className={INPUT} rows={4} spellCheck={false} value={enumText}
              onChange={(e) => { setEnumText(e.target.value); set({ values: e.target.value.split('\n').map((s) => s.trim()).filter((s) => s !== '') }); }} />
          </div>
          <div className="col-span-2">
            <label className="mb-1 inline-flex items-center gap-2 text-xs font-medium text-slate-600">
              <input type="checkbox" checked={!!field.weights} onChange={(e) => { if (e.target.checked) { const w = field.values.map(() => 1); setWeightText(w.join('\n')); set({ weights: w }); } else set({ weights: undefined }); }} />
              Weighted (relative weights, one per line, same order)
            </label>
            {field.weights && (
              <textarea id={`${p}-w`} aria-label="Weights" className={INPUT} rows={4} spellCheck={false} value={weightText}
                onChange={(e) => { setWeightText(e.target.value); set({ weights: e.target.value.split('\n').filter((s) => s.trim() !== '').map((s) => Number(s.trim())) }); }} />
            )}
          </div>
        </>)}
        {field.type === 'reference' && (<>
          <div>
            <label className={LABEL} htmlFor={`${p}-rt`}>Table</label>
            <select id={`${p}-rt`} className={INPUT} value={field.table} onChange={(e) => {
              const t = tables.find((x) => x.id === Number(e.target.value));
              const k = t?.fields.find((f) => isKeyField(f) && !f.nullable);
              set({ table: Number(e.target.value), field: k?.id ?? 0 });
            }}>
              {!refTarget && <option value={field.table}>(choose)</option>}
              {otherTables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label className={LABEL} htmlFor={`${p}-rf`}>Key field</label>
            <select id={`${p}-rf`} className={INPUT} value={field.field} onChange={(e) => set({ field: Number(e.target.value) })}>
              {!refTarget?.fields.some((f) => f.id === field.field) && <option value={field.field}>(choose)</option>}
              {(refTarget?.fields ?? []).filter((f) => isKeyField(f) && !f.nullable).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <div>
            <label className={LABEL} htmlFor={`${p}-rs`}>Spread</label>
            <select id={`${p}-rs`} className={INPUT} value={field.skew} onChange={(e) => set({ skew: Number(e.target.value) })}>
              <option value={1}>Even</option>
              <option value={2}>Some parents get more</option>
              <option value={3}>Many parents get few</option>
              <option value={4}>Heavily skewed</option>
            </select>
          </div>
        </>)}
        {(field.type === 'email' || field.type === 'username') && (() => {
          const firsts = earlier.filter((f) => f.type === 'first_name');
          const lasts = earlier.filter((f) => f.type === 'last_name');
          const options = [
            ...earlier.filter((f) => f.type === 'full_name').map((f) => ({ value: `full:${f.id}`, label: `${f.name} (full name)` })),
            ...firsts.flatMap((a) => lasts.map((b) => ({ value: `fl:${a.id}:${b.id}`, label: `${a.name} and ${b.name}` }))),
          ];
          const nf = field.nameFrom;
          const current = !nf ? 'none' : 'full' in nf ? `full:${nf.full}` : `fl:${nf.first}:${nf.last}`;
          const pick = (v: string) => {
            if (v === 'none') return set({ nameFrom: null });
            const [kind, a, b] = v.split(':');
            set({ nameFrom: kind === 'full' ? { full: Number(a) } : { first: Number(a), last: Number(b) } });
          };
          return (
            <div className="col-span-2">
              <label className={LABEL} htmlFor={`${p}-nf`}>Take the name from</label>
              <select id={`${p}-nf`} className={INPUT} value={current} onChange={(e) => pick(e.target.value)}>
                <option value="none">A random name (not linked)</option>
                {nf && !options.some((o) => o.value === current) && <option value={current}>(choose)</option>}
                {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {options.length === 0 && !nf && <span className="text-xs text-slate-500">Put a first and last name field, or a full name field, above this one to link them.</span>}
            </div>
          );
        })()}
        {field.type === 'lookup' && (<>
          <div>
            <label className={LABEL} htmlFor={`${p}-lv`}>Through reference</label>
            <select id={`${p}-lv`} className={INPUT} value={field.via} onChange={(e) => set({ via: Number(e.target.value), field: 0 })}>
              {!lookupVia && <option value={field.via}>(choose)</option>}
              {earlierRefs.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
          <div>
            <label className={LABEL} htmlFor={`${p}-lf`}>Copy column</label>
            <select id={`${p}-lf`} className={INPUT} value={field.field} onChange={(e) => set({ field: Number(e.target.value) })}>
              {!lookupParent?.fields.some((f) => f.id === field.field) && <option value={field.field}>(choose)</option>}
              {(lookupParent?.fields ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>
        </>)}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="inline-flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={field.nullable} onChange={(e) => set({ nullable: e.target.checked, nullProbability: e.target.checked ? (field.nullProbability || 0.1) : 0 })} />
          Allow empty values
        </label>
        {field.nullable && (
          <span className="inline-flex min-h-11 items-center gap-2">
            <label htmlFor={`${p}-np`} className="text-xs text-slate-600">Chance (0 to 1)</label>
            <span className="w-24"><NumInput id={`${p}-np`} value={field.nullProbability} min={0} max={1} step={0.05} onCommit={(n) => set({ nullProbability: n })} /></span>
          </span>
        )}
        {UNIQUE_CAPABLE.has(field.type) && 'unique' in field && (
          <label className="inline-flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={field.unique} onChange={(e) => set(field.type === 'integer' && e.target.checked ? { unique: true, distribution: 'uniform' } : { unique: e.target.checked })} />
            Unique values
          </label>
        )}
      </div>
      {!isKey && <RulesEditor field={field} earlier={earlier} kindOf={kindOf} onChange={(rules) => set({ rules })} />}
      {errors.length > 0 && (
        <ul className="mt-2" role="alert">
          {errors.map((m, i) => <li key={i} className={ERR}>{m}</li>)}
        </ul>
      )}
    </li>
  );
}
