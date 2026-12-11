import type { Currency } from './host-api';

export interface CompendiumOption { id: string; name: string }
export interface CompendiumItem extends CompendiumOption {
  kind: 'weapon' | 'armor' | 'tool' | 'gear' | 'magic_item';
  attunement: boolean;
  variants: (CompendiumOption & { spells?: CompendiumOption[] })[];
  bases: CompendiumOption[];
  cost?: { amount: number; coin: keyof Currency };
  service?: { per?: 'day' | 'mile' };
  mount?: { monsterId: string; monsterName: string; carryingCapacity: number };
}
export interface CompendiumSelection {
  quantity: number;
  variantId?: string;
  baseItemId?: string;
  spellId?: string;
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function option(value: unknown): value is CompendiumOption {
  return record(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.name === 'string';
}
function options(value: unknown): value is CompendiumOption[] {
  return Array.isArray(value) && value.every(option);
}
export function isCompendiumItem(value: unknown): value is CompendiumItem {
  if (!record(value) || !option(value)) return false;
  return typeof value.kind === 'string' && ['weapon', 'armor', 'tool', 'gear', 'magic_item'].includes(value.kind) &&
    typeof value.attunement === 'boolean' && options(value.bases) &&
    Array.isArray(value.variants) && value.variants.every((v: unknown) =>
      record(v) && option(v) && (v.spells === undefined || options(v.spells))) &&
    (value.cost === undefined || (record(value.cost) && typeof value.cost.amount === 'number' &&
      Number.isFinite(value.cost.amount) && typeof value.cost.coin === 'string' && ['pp', 'gp', 'ep', 'sp', 'cp'].includes(value.cost.coin))) &&
    (value.service === undefined || (record(value.service) &&
      (value.service.per === undefined || value.service.per === 'day' || value.service.per === 'mile'))) &&
    (value.mount === undefined || (record(value.mount) && typeof value.mount.monsterId === 'string' &&
      typeof value.mount.monsterName === 'string' && typeof value.mount.carryingCapacity === 'number' &&
      Number.isFinite(value.mount.carryingCapacity)));
}

export function compendiumIntentData(item: CompendiumItem, selection: CompendiumSelection) {
  const { quantity, variantId, baseItemId, spellId } = selection;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > (item.service ? 1000 : 9999)) return null;
  if (item.service) return { kind: 'inventory.pay' as const, data: { itemId: item.id, quantity } };
  const variant = item.variants.find((v) => v.id === variantId);
  if (item.variants.length ? !variant : variantId !== undefined) return null;
  if (item.bases.length > 1 ? !item.bases.some((b) => b.id === baseItemId) : baseItemId !== undefined) return null;
  const spells = variant?.spells ?? [];
  if (spells.length ? !spells.some((s) => s.id === spellId) : spellId !== undefined) return null;
  return { kind: 'inventory.add' as const, data: {
    itemId: item.id, quantity, ...(variantId !== undefined ? { variantId } : {}),
    ...(baseItemId !== undefined ? { baseItemId } : {}), ...(spellId !== undefined ? { spellId } : {}),
  } };
}
