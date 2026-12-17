import { useState } from 'react';
import { FIELD_TYPES, type TField, type TFieldType } from '../lib/schema';
import { FIELD_META, UNIQUE_CAPABLE } from '../lib/field-meta';
import { BTN_ICON, CARD, ERR, INPUT, LABEL } from '../lib/ui';
import { NumInput } from './NumInput';

interface IFieldCardProps {
  field: TField;
  index: number;
  count: number;
  errors: string[];
  onChange: (f: TField) => void;
  onRetype: (t: TFieldType) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const groups = ['Basic', 'Personal', 'Address'] as const;

export function FieldCard({ field, index, count, errors, onChange, onRetype, onMove, onDuplicate, onDelete }: IFieldCardProps) {
  const p = `f${field.id}`;
  const [enumText, setEnumText] = useState(field.type === 'enum' ? field.values.join('\n') : '');
  const set = (patch: Record<string, unknown>) => onChange({ ...field, ...patch } as TField);
  return (
    <li className={CARD} data-testid={`field-${field.name}`}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[10rem] flex-1">
          <label className={LABEL} htmlFor={`${p}-name`}>Field name</label>
          <input id={`${p}-name`} className={INPUT} value={field.name} maxLength={80} spellCheck={false} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="min-w-[10rem]">
          <label className={LABEL} htmlFor={`${p}-type`}>Type</label>
          <select id={`${p}-type`} className={INPUT} value={field.type} onChange={(e) => onRetype(e.target.value as TFieldType)}>
            {groups.map((g) => (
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
      <p className="mt-1 text-xs text-slate-500">{FIELD_META[field.type].hint}</p>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {field.type === 'sequence' && (<>
          <div><label className={LABEL} htmlFor={`${p}-start`}>Start</label><NumInput id={`${p}-start`} value={field.start} integer onCommit={(n) => set({ start: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-step`}>Step</label><NumInput id={`${p}-step`} value={field.step} integer onCommit={(n) => set({ step: n })} /></div>
        </>)}
        {field.type === 'integer' && (<>
          <div><label className={LABEL} htmlFor={`${p}-min`}>Min</label><NumInput id={`${p}-min`} value={field.min} integer onCommit={(n) => set({ min: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-max`}>Max</label><NumInput id={`${p}-max`} value={field.max} integer onCommit={(n) => set({ max: n })} /></div>
        </>)}
        {field.type === 'float' && (<>
          <div><label className={LABEL} htmlFor={`${p}-min`}>Min</label><NumInput id={`${p}-min`} value={field.min} onCommit={(n) => set({ min: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-max`}>Max</label><NumInput id={`${p}-max`} value={field.max} onCommit={(n) => set({ max: n })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-dec`}>Decimals</label><NumInput id={`${p}-dec`} value={field.decimals} integer min={0} max={8} onCommit={(n) => set({ decimals: n })} /></div>
        </>)}
        {field.type === 'boolean' && (
          <div><label className={LABEL} htmlFor={`${p}-p`}>Chance of true (0 to 1)</label><NumInput id={`${p}-p`} value={field.trueProbability} min={0} max={1} step={0.05} onCommit={(n) => set({ trueProbability: n })} /></div>
        )}
        {field.type === 'date' && (<>
          <div><label className={LABEL} htmlFor={`${p}-dmin`}>Earliest</label><input id={`${p}-dmin`} className={INPUT} type="date" value={field.min} onChange={(e) => set({ min: e.target.value })} /></div>
          <div><label className={LABEL} htmlFor={`${p}-dmax`}>Latest</label><input id={`${p}-dmax`} className={INPUT} type="date" value={field.max} onChange={(e) => set({ max: e.target.value })} /></div>
        </>)}
        {field.type === 'phone' && (
          <div>
            <label className={LABEL} htmlFor={`${p}-pf`}>Format</label>
            <select id={`${p}-pf`} className={INPUT} value={field.phoneFormat} onChange={(e) => set({ phoneFormat: e.target.value })}>
              <option value="national">(212) 555-0142</option>
              <option value="international">+1 212 555 0142</option>
              <option value="digits">2125550142</option>
            </select>
          </div>
        )}
        {field.type === 'enum' && (
          <div className="col-span-2 sm:col-span-4">
            <label className={LABEL} htmlFor={`${p}-vals`}>Allowed values (one per line)</label>
            <textarea id={`${p}-vals`} className={INPUT} rows={4} spellCheck={false} value={enumText}
              onChange={(e) => { setEnumText(e.target.value); set({ values: e.target.value.split('\n').map((s) => s.trim()).filter((s) => s !== '') }); }} />
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={field.nullable} onChange={(e) => set({ nullable: e.target.checked, nullProbability: e.target.checked ? (field.nullProbability || 0.1) : 0 })} />
          Allow empty values
        </label>
        {field.nullable && (
          <span className="inline-flex items-center gap-2">
            <label htmlFor={`${p}-np`} className="text-xs text-slate-600">Chance (0 to 1)</label>
            <span className="w-24"><NumInput id={`${p}-np`} value={field.nullProbability} min={0} max={1} step={0.05} onCommit={(n) => set({ nullProbability: n })} /></span>
          </span>
        )}
        {UNIQUE_CAPABLE.has(field.type) && 'unique' in field && (
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={field.unique} onChange={(e) => set({ unique: e.target.checked })} />
            Unique values
          </label>
        )}
      </div>
      {errors.length > 0 && (
        <ul className="mt-2" role="alert">
          {errors.map((m, i) => <li key={i} className={ERR}>{m}</li>)}
        </ul>
      )}
    </li>
  );
}
