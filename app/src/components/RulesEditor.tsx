import { useState } from 'react';
import { RULE_OPS, type TField, type TRule } from '../lib/schema';
import type { TKind } from '../lib/schema-checks';
import { BTN, INPUT, LABEL } from '../lib/ui';

const OP_LABEL: Record<(typeof RULE_OPS)[number], string> = {
  eq: 'equals', ne: 'is not', gt: 'is greater than', ge: 'is at least', lt: 'is less than', le: 'is at most', in: 'is one of', is_null: 'is empty', not_null: 'is not empty',
};

function parseOne(text: string, kind: TKind | null): unknown {
  const t = text.trim();
  if (kind === 'int' || kind === 'float') return t !== '' && Number.isFinite(Number(t)) ? Number(t) : t;
  if (kind === 'bool') return t === 'true' ? true : t === 'false' ? false : t;
  return text;
}

function ValueInput({ id, label, value, kind, list, onChange }: { id: string; label: string; value: unknown; kind: TKind | null; list: boolean; onChange: (v: unknown) => void }) {
  const show = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v === undefined ? '' : String(v));
  const [text, setText] = useState(show(value));
  return (
    <div>
      <label className={LABEL} htmlFor={id}>{label}</label>
      <input id={id} className={INPUT} value={text} spellCheck={false} placeholder={kind === 'bool' ? 'true or false' : kind === 'date' ? 'YYYY-MM-DD' : kind === 'datetime' ? 'YYYY-MM-DDTHH:MM:SS' : list ? 'a, b, c' : ''}
        onChange={(e) => {
          setText(e.target.value);
          onChange(list ? e.target.value.split(',').map((s) => parseOne(s.trim(), kind)) : parseOne(e.target.value, kind));
        }} />
    </div>
  );
}

interface IRulesEditorProps {
  field: TField;
  earlier: TField[];
  kindOf: (f: TField) => TKind | null;
  onChange: (rules: TRule[]) => void;
}

export function RulesEditor({ field, earlier, kindOf, onChange }: IRulesEditorProps) {
  const rules = field.rules;
  const upd = (i: number, r: TRule) => onChange(rules.map((x, j) => (j === i ? r : x)));
  const first = earlier[0];
  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <p className="text-xs font-medium text-slate-600">Rules (first match applies in order, later rules can override)</p>
      {rules.map((r, i) => {
        const src = earlier.find((f) => f.id === r.when.field);
        const sk = src ? kindOf(src) : null;
        const noValue = r.when.op === 'is_null' || r.when.op === 'not_null';
        const p = `f${field.id}-r${i}`;
        return (
          <div key={i} className="mt-2 grid grid-cols-2 items-end gap-2 rounded-control bg-surface p-3 sm:grid-cols-6" data-testid="rule">
            <div>
              <label className={LABEL} htmlFor={`${p}-f`}>When field</label>
              <select id={`${p}-f`} className={INPUT} value={r.when.field} onChange={(e) => upd(i, { ...r, when: { ...r.when, field: Number(e.target.value), value: undefined } })}>
                {!src && <option value={r.when.field}>(choose)</option>}
                {earlier.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL} htmlFor={`${p}-o`}>Condition</label>
              <select id={`${p}-o`} className={INPUT} value={r.when.op} onChange={(e) => upd(i, { ...r, when: { ...r.when, op: e.target.value as TRule['when']['op'], value: undefined } })}>
                {RULE_OPS.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
              </select>
            </div>
            {noValue ? <div /> : <ValueInput key={`${r.when.field}-${r.when.op}`} id={`${p}-v`} label={r.when.op === 'in' ? 'Values (comma separated)' : 'Value'} value={r.when.value} kind={sk} list={r.when.op === 'in'} onChange={(v) => upd(i, { ...r, when: { ...r.when, value: v as TRule['when']['value'] } })} />}
            <div>
              <label className={LABEL} htmlFor={`${p}-a`}>Then</label>
              <select id={`${p}-a`} className={INPUT} value={r.then.action} onChange={(e) => upd(i, { ...r, then: { action: e.target.value as 'set_value' | 'set_null' } })}>
                <option value="set_null">leave empty</option>
                {field.type !== 'reference' && <option value="set_value">set to value</option>}
              </select>
            </div>
            {r.then.action === 'set_value' ? <ValueInput key={`${r.then.action}`} id={`${p}-tv`} label="Value" value={r.then.value} kind={kindOf(field)} list={false} onChange={(v) => upd(i, { ...r, then: { ...r.then, value: v as TRule['then']['value'] } })} /> : <div />}
            <button type="button" className={BTN} onClick={() => onChange(rules.filter((_, j) => j !== i))} aria-label={`Remove rule ${i + 1} of ${field.name}`}>Remove</button>
          </div>
        );
      })}
      <button type="button" className={`${BTN} mt-2`} disabled={!first || rules.length >= 5}
        onClick={() => first && onChange([...rules, { when: { field: first.id, op: 'is_null' }, then: { action: 'set_null' } }])}>
        Add rule
      </button>
      {!first && <span className="ml-2 text-xs text-slate-500">Rules can look at fields listed above this one.</span>}
    </div>
  );
}
