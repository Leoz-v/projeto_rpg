import type { InventoryEntry } from 'rules-engine';
import type { TidyItemSheetData } from '../tidy';
import type { ItemSummary } from '../../../shared/ipc';

import { sharedActivityUses } from './activity-resources';
type Activity = NonNullable<TidyItemSheetData['activities']>[number] & { uses?: ReturnType<typeof sharedActivityUses> };
type Capability = NonNullable<ItemSummary['npcCapabilities']>[number];

/** A capability must match the exact compendium item, variant and resolved base.
 * Never infer executable actions from names or descriptions.
 */
export function npcItemCapabilities(entry: InventoryEntry, catalog: ItemSummary | null | undefined) {
  const definition = catalog?.id === entry.itemId ? catalog : undefined;
  const baseItemId = entry.baseItemId ?? (definition?.bases.length === 1 ? definition.bases[0]?.id : undefined);
  // Catalog emits base-independent grants (charges, casting, healing) and
  // separate weapon/armor rows. Merge the applicable rows, never another base.
  const validBase = definition !== undefined && (definition.bases.length === 0
    ? baseItemId === undefined : definition.bases.some(base => base.id === baseItemId));
  const validVariant = definition !== undefined && (definition.variants.length === 0
    ? entry.variantId === undefined : definition.variants.some(variant => variant.id === entry.variantId));
  const capability = validBase && validVariant ? definition.npcCapabilities
    ?.filter(row => row.variantId === entry.variantId && (row.baseItemId === undefined || row.baseItemId === baseItemId))
    .reduce<Capability | undefined>((combined, row) => ({ ...combined, ...row }), undefined) : undefined;
  const scrollSpell = validBase && validVariant ? definition.variants.find(row => row.id === entry.variantId)?.spells?.find(spell => spell.id === entry.spellId) : undefined;
  return { capability, scrollSpell, chargeInfo: capability?.charges };
}

/** Read-only item-sheet data backed by existing NPC capability metadata. */
export function npcItemSheetData(tokenId: string, entry: InventoryEntry, name: string, catalog: ItemSummary | null | undefined): TidyItemSheetData {
  const definition = catalog?.id === entry.itemId ? catalog : undefined;
  const { capability, scrollSpell, chargeInfo } = npcItemCapabilities(entry, definition);
  const activities: Activity[] = [];
  if (capability?.weapon) activities.push({ id: 'attack', name: 'Atacar com arma', type: 'attack' });
  if (capability?.healing) activities.push({ id: 'heal', name: 'Usar em si', type: 'heal' });
  if (capability?.restoration) activities.push({ id: 'restore', name: 'Restaurar em si', type: 'utility' });
  if (scrollSpell) activities.push({ id: 'scroll', name: scrollSpell.name, type: 'cast' });
  for (const spell of capability?.casting?.spells ?? []) {
    const id = `spell:${spell.spellId}`;
    if (activities.some(row => row.id === id)) continue;
    activities.push({ id, name: spell.name, type: 'cast', ...(chargeInfo && spell.choices.some(choice => choice.charges > 0) ? { uses: sharedActivityUses({ available: Math.max(0, chargeInfo.max - (entry.chargesSpent ?? 0)), max: chargeInfo.max, regain: chargeInfo.regain }) } : {}), description: spell.choices.map(choice => `${choice.level}º círculo — ${choice.charges} carga(s)`).join('; ') });
  }
  return {
    id: JSON.stringify(['npc', tokenId, entry.instanceId]),
    name,
    subtype: capability?.weapon || definition?.kind === 'weapon' ? 'weapon'
      : definition?.kind === 'tool' ? 'tool' : capability?.healing || capability?.restoration || scrollSpell ? 'consumable' : 'equipment',
    description: 'Instância do inventário do NPC. O Host valida e resolve as ações suportadas. O bloco publicado não é alterado.',
    quantity: entry.quantity,
    ...(definition?.image ? { image: definition.image } : {}),
    equipped: entry.equipped,
    attunement: entry.attuned ? 'attuned' : definition?.attunement ? 'required' : 'none',
    ...(definition?.cost === undefined ? {} : { price: { value: definition.cost.amount, denomination: definition.cost.coin } }),
    details: chargeInfo ? { usesValue: Math.max(0, chargeInfo.max - (entry.chargesSpent ?? 0)), usesMax: chargeInfo.max, recovery: chargeInfo.regain } : {},
    activities,
  };
}
