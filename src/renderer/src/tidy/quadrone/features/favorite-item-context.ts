import type { InventoryLine, WeaponAttack } from '../host-api';

/** Use the same eligibility in inventory and favorite menus; the Host is authoritative. */
export function canEquip(line: Pick<InventoryLine, 'kind' | 'activities'>): boolean {
  return line.kind === 'weapon' || line.kind === 'armor' || line.kind === 'magic_item' || line.activities?.some(activity => activity.activation === 'equipped') === true;
}

/** Older host bridges expose charge data as unknown. Never infer a balance
 * from inventory quantity or a spell's price. Only display valid live totals. */
export function favoriteCharges(charges: unknown): { available: number; max: number } | undefined {
  if (!charges || typeof charges !== 'object' || !('available' in charges) || !('max' in charges)) return undefined;
  const { available, max } = charges;
  if (typeof available !== 'number' || typeof max !== 'number' ||
      !Number.isSafeInteger(available) || !Number.isSafeInteger(max) || max <= 0 || available < 0 || available > max) return undefined;
  return { available, max };
}

/** Only route an item favorite to a uniquely identified derived attack.
 * Ambiguous or missing attacks stay inspectable, not executable. */
export function favoriteWeaponAttack(line: Pick<InventoryLine, 'instanceId' | 'kind'>, attacks: readonly WeaponAttack[]): WeaponAttack | undefined {
  if (line.kind !== 'weapon' && line.kind !== 'magic_item') return undefined;
  const matches = attacks.filter(attack => attack.instanceId === line.instanceId);
  return matches.length === 1 ? matches[0] : undefined;
}
