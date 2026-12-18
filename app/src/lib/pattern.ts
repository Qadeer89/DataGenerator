import limits from './limits.json' with { type: 'json' };

export type TPatternItem =
  | { kind: 'lit'; text: string }
  | { kind: 'rand'; cls: string; lo: number; hi: number }
  | { kind: 'num'; width: number };

const CLASSES = new Set(['d', 'a', 'A', 'x', 'X', 'w', 'W']);
const CONTROL = /[\u0000-\u001f\u007f]/;

export const PATTERN_HELP = '{d} digit, {a} lowercase, {A} uppercase, {x} hex, {X} HEX, {w} lowercase+digit, {W} UPPERCASE+digit, {n} row number, {n:6} zero-padded. Repeat with {d:4} or {d:2-5}. Write {{ and }} for literal braces.';

/** Mirror of parse_pattern in public/py/tdg_engine.py. Shared test vectors keep the two in step. */
export function parsePattern(p: string): { ok: true; items: TPatternItem[]; hasRowNumber: boolean } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (p.length < 1 || p.length > 300) return fail('Pattern must be 1 to 300 characters');
  if (CONTROL.test(p)) return fail('Pattern must not contain control characters');
  const items: TPatternItem[] = [];
  let lit = '';
  let litTotal = 0;
  let i = 0;
  while (i < p.length) {
    const c = p[i] as string;
    if (c === '{') {
      if (p[i + 1] === '{') { lit += '{'; i += 2; continue; }
      const j = p.indexOf('}', i);
      if (j < 0) return fail('Unclosed { in pattern');
      const body = p.slice(i + 1, j);
      if (lit) { items.push({ kind: 'lit', text: lit }); litTotal += lit.length; lit = ''; }
      const colon = body.indexOf(':');
      const cls = colon < 0 ? body : body.slice(0, colon);
      const rep = colon < 0 ? '' : body.slice(colon + 1);
      if (cls === 'n') {
        let width = 0;
        if (colon >= 0) {
          if (!/^\d+$/.test(rep) || +rep < 1 || +rep > 12) return fail('{n:W} width must be 1 to 12');
          width = +rep;
        }
        items.push({ kind: 'num', width });
      } else if (CLASSES.has(cls)) {
        let lo = 1;
        let hi = 1;
        if (colon >= 0) {
          const m = /^(\d+)(?:-(\d+))?$/.exec(rep);
          if (!m) return fail('Repeat must be N or A-B');
          lo = +(m[1] as string);
          hi = m[2] === undefined ? lo : +m[2];
        }
        if (lo < 1 || lo > hi || hi > 32) return fail('Repeat must be between 1 and 32');
        items.push({ kind: 'rand', cls, lo, hi });
      } else return fail(`Unknown pattern token {${body}}`);
      i = j + 1;
    } else if (c === '}') {
      if (p[i + 1] === '}') { lit += '}'; i += 2; continue; }
      return fail('Unmatched } in pattern');
    } else { lit += c; i += 1; }
  }
  if (lit) { items.push({ kind: 'lit', text: lit }); litTotal += lit.length; }
  const tokens = items.filter((x) => x.kind !== 'lit');
  if (tokens.length === 0) return fail('Pattern needs at least one {token}');
  if (tokens.length > limits.maxPatternTokens || litTotal > limits.maxPatternLiteralChars) return fail('Pattern is too long');
  const randChars = items.reduce((a, x) => a + (x.kind === 'rand' ? x.hi : 0), 0);
  if (randChars > limits.maxPatternRandomChars) return fail(`Pattern may generate at most ${limits.maxPatternRandomChars} random characters`);
  const numLen = items.reduce((a, x) => a + (x.kind === 'num' ? (x.width === 0 ? 12 : Math.max(x.width, 7)) : 0), 0);
  if (litTotal + randChars + numLen > limits.maxPatternOutputLength) return fail('Pattern output could exceed the length limit');
  return { ok: true, items, hasRowNumber: items.some((x) => x.kind === 'num') };
}

export function patternAvgLength(items: TPatternItem[]): number {
  return items.reduce((a, x) => a + (x.kind === 'lit' ? x.text.length : x.kind === 'num' ? Math.max(x.width, 6) : (x.lo + x.hi) / 2), 0);
}
