import type { SessionToken } from '../host-api';

export function resolveNpcHitPoints(hp: SessionToken['hp'], average: number) {
  const max = hp?.max ?? average;
  const current = hp?.damage !== undefined ? max - hp.damage : hp?.current ?? max;
  return { max, current: Math.max(0, Math.min(max, current)), temp: hp?.temp ?? 0 };
}

export function parseNpcHpAmount(raw: string, kind: 'max' | 'temp'): number | null {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  const amount = Number(text);
  return Number.isSafeInteger(amount) && amount >= (kind === 'max' ? 1 : 0) && amount <= 100_000 ? amount : null;
}
