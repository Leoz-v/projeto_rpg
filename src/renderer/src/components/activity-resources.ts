export function independentActivityUses(uses: { max: number; available?: number | undefined; recovery: 'short_rest' | 'long_rest' | 'dawn' | 'manual'; amount?: number | undefined }) {
  const label = { short_rest: 'Descanso curto', long_rest: 'Descanso longo', dawn: 'Amanhecer', manual: 'Manual' }[uses.recovery];
  return { scope: 'activity' as const, max: uses.max, available: uses.available ?? uses.max, recovery: uses.recovery === 'manual' ? 'Ajuste pelo mestre' : label + (uses.amount ? ': +' + String(uses.amount) : ': todos') };
}

/** Presentation only. Costs and charge totals come from the engine. */
export function sharedActivityUses(charges: { available: number; max: number; regain?: string | undefined }) {
  return { available: charges.available, max: charges.max, scope: 'item' as const,
    ...(charges.regain === undefined ? {} : { recovery: `Amanhecer: ${charges.regain}` }) };
}

export function affordableUseCharges(min: number | undefined, max: number | undefined, available: number): number[] {
  if (min === undefined || !Number.isSafeInteger(min) || min < 0 || !Number.isSafeInteger(available)) return [];
  const limit = max ?? min;
  if (!Number.isSafeInteger(limit) || limit < min || limit > 10) return [];
  return Array.from({ length: Math.max(0, Math.min(limit, available) - min + 1) }, (_, i) => min + i);
}
