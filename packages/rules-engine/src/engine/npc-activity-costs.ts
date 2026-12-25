import type { Creature } from '../schemas/creature';
import type { Item, Inventory, InventoryEntry, ItemActivity } from '../schemas';
import { type ActivityCostStatus, planActivityCosts } from './item-activity-costs';
import { availableMonsterUses, LEGENDARY_ACTIONS_ID, withMonsterUse, type LimitedFeature } from './monster-uses';
import { monsterSpells } from './monster-spells';

export function npcActivityFeatures(creature: Creature): LimitedFeature[] {
  return [...creature.actions, ...creature.traits,
    ...(creature.legendaryActionUses ? [{ id: LEGENDARY_ACTIONS_ID, name: 'Ações Lendárias', limit: { per: 'round', ...creature.legendaryActionUses } }] : []),
    ...monsterSpells(creature).flatMap((s): LimitedFeature[] => s.use ? [{ id: s.use.id, name: s.spellId, limit: { per: 'day', count: s.use.perDay } }] : [])];
}

/** Recursos de NPCs são usos do bloco, não espaços de magia ou recursos de PC. */
export function planNpcActivityCosts(activity: ItemActivity, entry: InventoryEntry, inventory: Inventory, creature: Creature, uses: { spent: Record<string, number>; lair: boolean },
  lookup: (id: string) => Item | undefined) {
  const plan = planActivityCosts((activity.costs ?? []).filter(cost => cost.kind === 'material'), entry.instanceId, inventory, null, { byLevel: {}, pact: 0 }, {}, lookup);
  const statuses: ActivityCostStatus[] = [...plan.statuses];
  let spent = uses.spent;
  const features = npcActivityFeatures(creature);
  for (const cost of activity.costs ?? []) {
    if (cost.kind === 'material') continue;
    if (cost.kind !== 'resource') {
      statuses.push({ label: 'Espaços de magia não existem na ficha de NPC', amount: cost.quantity, available: 0 });
      continue;
    }
    const feature = features.find(row => row.id === cost.resourceId);
    const available = feature?.limit ? availableMonsterUses({ id: feature.id, limit: feature.limit }, { ...uses, spent }) : 0;
    statuses.push({ label: feature?.name ?? cost.resourceId, amount: cost.amount, available });
    if (feature?.limit && available >= cost.amount) spent = withMonsterUse(spent, feature.id, cost.amount);
  }
  const blocked = statuses.find(cost => cost.available < cost.amount);
  return { statuses, materials: plan.materials, spent, problem: blocked ? blocked.label + ': saldo insuficiente' : undefined };
}

export function npcActivityUnsupported(activity: ItemActivity): string | undefined {
  if (activity.use.parts.some(part => part.kind === 'recover_slot' || part.kind === 'permanent' || part.kind === 'buff')) return 'Parte da atividade exige ficha de personagem';
  if (activity.costs?.some(cost => cost.kind === 'spell_slot' || cost.kind === 'pact_slot')) return 'Espaços de magia não existem na ficha de NPC';
  return undefined;
}
