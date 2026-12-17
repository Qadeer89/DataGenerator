import { useEffect, useState } from 'react';
import { INPUT } from '../lib/ui';

interface INumInputProps {
  id: string;
  value: number;
  onCommit: (n: number) => void;
  step?: number | 'any';
  min?: number;
  max?: number;
  integer?: boolean;
}

/** Keeps what the user is typing as text and only commits finished numbers. */
export function NumInput({ id, value, onCommit, step = 'any', min, max, integer = false }: INumInputProps) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((t) => (Number(t) === value ? t : String(value)));
  }, [value]);
  return (
    <input
      id={id}
      className={INPUT}
      type="number"
      inputMode={integer ? 'numeric' : 'decimal'}
      step={step}
      min={min}
      max={max}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== '' && Number.isFinite(n) && (!integer || Number.isInteger(n))) onCommit(n);
      }}
    />
  );
}
