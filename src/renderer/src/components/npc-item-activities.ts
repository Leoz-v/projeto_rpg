import type { InventoryEntry } from 'rules-engine';
import type { TidyItemSheetData } from 'tidy5e-sheet';
import type { ItemSummary } from '../../../shared/ipc';

type Activity = NonNullable<TidyItemSheetData['activities']>[number];

/** A capability must match the exact compendium item, variant and resolved base.
 * Never infer executable actions from names or descriptions.
 */
export function npcItemCapabilities(entry: InventoryEntry, catalog: ItemSummary | null | undefined) {
  const definition = catalog?.id === entry.itemId ? catalog : undefined;
  const baseItemId = entry.baseItemId ?? (definition?.bases.length === 1 ? definition.bases[0]?.id : undefined);
  const capability = definition?.npcCapabilities?.find(row => row.variantId === entry.variantId && row.baseItemId === baseItemId);
  const scrollSpell = definition?.variants.find(row => row.id === entry.variantId)?.spells?.find(spell => spell.id === entry.spellId);
  return { capability, scrollSpell, chargeInfo: capability?.charges };
}

/** Read-only item-sheet data backed by existing NPC capability metadata. */
export function npcItemSheetData(tokenId: string, entry: InventoryEntry, name: string, catalog: ItemSummary | null | undefined): TidyItemSheetData {
  const definition = catalog?.id === entry.itemId ? catalog : undefined;
  const { capability, scrollSpell, chargeInfo } = npcItemCapabilities(entry, definition);
  const activities: Activity[] = [];
  if (capability?.weapon) activities.push({ id: 'attack', name: 'Atacar com arma', type: 'attack' });
  if (capability?.healing) activities.push({ id: 'heal', name: 'Usar em si', type: 'heal' });
  if (scrollSpell) activities.push({ id: 'scroll', name: scrollSpell.name, type: 'cast' });
  for (const spell of capability?.casting?.spells ?? []) {
    const id = `spell:${spell.spellId}`;
    if (activities.some(row => row.id === id)) continue;
    activities.push({ id, name: spell.name, type: 'cast', description: spell.choices.map(choice => `${choice.level}º círculo — ${choice.charges} carga(s)`).join('; ') });
  }
  return {
    id: JSON.stringify(['npc', tokenId, entry.instanceId]),
    name,
    subtype: capability?.weapon || definition?.kind === 'weapon' ? 'weapon'
      : definition?.kind === 'tool' ? 'tool' : capability?.healing || scrollSpell ? 'consumable' : 'equipment',
    description: 'Instância do inventário do NPC. O Host valida e resolve as ações suportadas. O bloco publicado não é alterado.',
    quantity: entry.quantity,
    equipped: entry.equipped,
    attunement: entry.attuned ? 'attuned' : definition?.attunement ? 'required' : 'none',
    ...(definition?.cost === undefined ? {} : { price: { value: definition.cost.amount, denomination: definition.cost.coin } }),
    details: chargeInfo ? { usesValue: Math.max(0, chargeInfo.max - (entry.chargesSpent ?? 0)), usesMax: chargeInfo.max, recovery: chargeInfo.regain } : {},
    activities,
  };
}
