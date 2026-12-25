import { activityUsesAvailable } from 'rules-engine/item-use';
import { npcActivityUnsupported } from 'rules-engine/npc-activity-costs';
import type { InventoryEntry, ItemActivity } from 'rules-engine/schemas';
import { activityDescription, activityTime } from './item-activity-presentation';
import type { TidyItemSheetData } from '../tidy';
import type { ItemSummary } from '../../../shared/ipc';
import { toTidyDefinition } from './tidy-definition';
import type { Item } from 'rules-engine/schemas';

export type NpcItemCatalog = ItemSummary & { definition?: Item };

import { independentActivityUses, sharedActivityUses } from './activity-resources';
type Activity = NonNullable<TidyItemSheetData['activities']>[number];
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
  return { capability, scrollSpell, chargeInfo: capability?.charges, named: capability?.activities ?? [] };
}

export function npcNamedActivityProblem(activity: ItemActivity, entry: InventoryEntry, catalog: ItemSummary | null | undefined): string | undefined {
  const { capability, chargeInfo } = npcItemCapabilities(entry, catalog);
  return npcActivityUnsupported(activity) ??
    (activity.activation === 'attuned' || capability?.requiresAttunement ? !entry.attuned ? 'Exige sintonização' : undefined : undefined) ??
    (activity.activation === 'equipped' && !entry.equipped ? 'Exige que o item esteja equipado' : undefined) ??
    (entry.quantity < activity.quantity ? 'Quantidade insuficiente' : undefined) ??
    (activity.uses && (entry.quantity !== 1 || activityUsesAvailable(activity, entry) <= 0) ? 'Usos da atividade indisponíveis' : undefined) ??
    (activity.use.charges !== undefined && (!chargeInfo || chargeInfo.max - (entry.chargesSpent ?? 0) < activity.use.charges) ? 'Cargas insuficientes' : undefined);
}

/** Read-only item-sheet data backed by existing NPC capability metadata. */
export function npcItemSheetData(tokenId: string, entry: InventoryEntry, name: string, catalog: NpcItemCatalog | null | undefined): TidyItemSheetData {
  const definition = catalog?.id === entry.itemId ? catalog : undefined;
  const { capability, scrollSpell, chargeInfo, named } = npcItemCapabilities(entry, definition);
  const actual = definition?.definition?.id === entry.itemId ? definition.definition : undefined;
  const projected = actual ? toTidyDefinition({ id: entry.itemId, revision: 1, definition: actual }) : undefined;
  const variant = actual?.kind === 'magic_item' ? actual.variants.find(v => v.id === entry.variantId) : undefined;
  const cost = variant?.cost ?? actual?.cost ?? definition?.cost;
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
  for (const activity of named) {
    const time = activityTime(activity.time);
    const problem = npcNamedActivityProblem(activity, entry, definition);
    activities.push({ id: 'use:' + activity.id, name: activity.name, type: 'utility',
      ...(time ? { activation: time } : {}),
      ...(activity.uses ? { uses: independentActivityUses({ ...activity.uses, available: activityUsesAvailable(activity, entry) }) }
        : activity.use.charges !== undefined && chargeInfo ? { uses: sharedActivityUses({ available: Math.max(0, chargeInfo.max - (entry.chargesSpent ?? 0)), max: chargeInfo.max, regain: chargeInfo.regain }) } : {}),
      description: [activityDescription(activity), problem].filter(Boolean).join(' · '),
    });
  }
  const { chatDescription, ...presentation } = projected ?? {};
  return {
    ...presentation,
    id: JSON.stringify(['npc', tokenId, entry.instanceId]),
    name,
    subtype: projected?.subtype === 'loot' ? 'loot' : capability?.weapon || definition?.kind === 'weapon' ? 'weapon'
      : definition?.kind === 'tool' ? 'tool' : capability?.healing || capability?.restoration || scrollSpell ? 'consumable' : projected?.subtype ?? 'equipment',
    description: entry.appearance?.description ?? projected?.description ?? 'Instância do inventário do NPC. O Host valida e resolve as ações suportadas. O bloco publicado não é alterado.',
    quantity: entry.quantity,
    ...(entry.appearance?.description === undefined && chatDescription !== undefined ? { chatDescription } : {}),
    ...(entry.appearance?.artwork ? { image: `vtt-asset://${entry.appearance.artwork}` } : definition?.image ? { image: definition.image } : {}),
    equipped: entry.equipped,
    attunement: entry.attuned ? 'attuned' : definition?.attunement ? 'required' : 'none',
    ...(actual?.weight === undefined ? {} : { weight: actual.weight / (actual.perPurchase ?? 1) }),
    ...(variant?.rarity === undefined ? {} : { rarity: variant.rarity }),
    ...(cost === undefined ? {} : { price: { value: cost.amount, denomination: cost.coin } }),
    details: { ...projected?.details, ...(chargeInfo ? { usesValue: Math.max(0, chargeInfo.max - (entry.chargesSpent ?? 0)), usesMax: chargeInfo.max, recovery: chargeInfo.regain } : {}) },
    activities,
  };
}
