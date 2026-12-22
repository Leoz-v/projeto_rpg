import type { SessionToken } from '../host-api';

export function resolveNpcHitPoints(hp: SessionToken['hp'], average: number) {
  const max = hp?.max ?? average;
  const current = hp?.damage !== undefined ? max - hp.damage : hp?.current ?? max;
  return { max, current: Math.max(0, Math.min(max, current)), temp: hp?.temp ?? 0, tempMax: hp?.tempMax ?? 0, baseMax: max - (hp?.tempMax ?? 0) };
}

export function parseNpcHpAmount(raw: string, kind: 'max' | 'temp' | 'tempMax'): number | null {
  const text = raw.trim();
  if (!(kind === 'tempMax' ? /^[+-]?\d+$/ : /^\d+$/).test(text)) return null;
  const amount = Number(text);
  return Number.isSafeInteger(amount) && amount >= (kind === 'max' ? 1 : kind === 'tempMax' ? -100_000 : 0) && amount <= 100_000 ? amount : null;
}

/** The shared HP editor resolves the latest value on submission. Temporary PV
 * support signed deltas; Max remains the absolute token maximum, not tempmax. */
export function npcHpChange(field: 'value' | 'max' | 'temp', current: number, raw: string): { kind: 'damage' | 'healing' | 'temp' | 'max'; amount: number } | null {
  const text = raw.trim();
  if (field === 'max') {
    const amount = parseNpcHpAmount(text, 'max');
    return amount === null ? null : { kind: 'max', amount };
  }
  if (!/^[+-]?\d+$/.test(text)) return null;
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed)) return null;
  const signed = /^[+-]/.test(text);
  const value = field === 'value' ? signed ? parsed : parsed - current : signed ? Math.max(0, current + parsed) : parsed;
  if (!Number.isSafeInteger(value) || Math.abs(value) > 100_000) return null;
  return field === 'temp' ? { kind: 'temp', amount: value } : { kind: value < 0 ? 'damage' : 'healing', amount: Math.abs(value) };
}
