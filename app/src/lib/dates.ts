const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

export const isRealDate = (s: string) => {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const isRealDatetime = (s: string) => {
  if (!DATETIME_RE.test(s)) return false;
  const d = new Date(s + 'Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 19) === s;
};
