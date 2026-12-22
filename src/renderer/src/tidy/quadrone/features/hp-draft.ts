export type HpField = 'value' | 'temp' | 'max' | 'tempMax';

/** A passive refresh must not turn an untouched draft into a write. A signed
 * delta operates on the latest value; an absolute draft must not overwrite
 * a concurrent change to the field the user opened. */
export function decideHpDraft(field: HpField, opened: number, current: number, raw: string): 'unchanged' | 'conflict' | 'submit' {
  const input = raw.trim();
  if (!input || ((field === 'tempMax' ? /^[+-]?\d+$/ : /^\d+$/).test(input) && (Number(input) === opened || Number(input) === current))) return 'unchanged';
  const delta = (field === 'value' || field === 'temp') && /^[+-]\d+$/.test(input);
  if (delta && Number(input) === 0) return 'unchanged';
  return opened !== current && !delta ? 'conflict' : 'submit';
}
