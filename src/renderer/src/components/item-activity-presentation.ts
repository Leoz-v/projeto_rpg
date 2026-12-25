import type { ItemActivity, ItemActivityCost, InventoryActivityLine } from 'rules-engine';
import type { TidyItemSheetData } from '../tidy';
import { independentActivityUses } from './activity-resources';

const times = { action: 'Ação', bonus: 'Ação bônus', reaction: 'Reação', minute: 'Minuto', hour: 'Hora', special: 'Especial' } as const;
const activation = { carried: 'Carregado', equipped: 'Equipado', attuned: 'Sintonizado' } as const;

export function activityTime(time: ItemActivity['time']): string | undefined {
  return time === undefined ? undefined : times[time];
}

function declaredCostLabel(cost: ItemActivityCost): string {
  if (cost.kind === 'material') return `${cost.itemId}: ${cost.quantity}`;
  if (cost.kind === 'resource') return `${cost.resourceId}: ${cost.amount}`;
  return cost.kind === 'pact_slot' ? `Pacto: ${cost.quantity}` : `Espaço ${cost.level}º: ${cost.quantity}`;
}
function consumption(cost: ItemActivityCost): { type: string; target: string; value: string } {
  if (cost.kind === 'material') return { type: 'material', target: cost.itemId, value: String(cost.quantity) };
  if (cost.kind === 'resource') return { type: 'resource', target: cost.resourceId, value: String(cost.amount) };
  return { type: 'spellSlots', target: cost.kind === 'pact_slot' ? 'pact' : 'spell' + String(cost.level), value: String(cost.quantity) };
}

export function activityDescription(activity: ItemActivity | InventoryActivityLine): string {
  const use = activity.use;
  return [activation[activity.activation], activity.quantity ? `Consome ${activity.quantity} unidade(s)` : undefined,
    use.charges !== undefined ? `Cargas: ${use.charges}${use.maxCharges !== undefined ? '–' + String(use.maxCharges) : ''}` : undefined,
    activity.uses ? independentActivityUses(activity.uses).recovery : undefined,
    ...((activity.costs ?? []).map(cost => 'label' in cost ? `${cost.label}: ${cost.amount} / ${cost.available} disponível(is)` : declaredCostLabel(cost))),
    'problem' in activity ? activity.problem : undefined].filter(Boolean).join(' · ');
}

export function definitionActivity(activity: ItemActivity, variant?: { id: string; name: string }): NonNullable<TidyItemSheetData['activities']>[number] {
  const time = activityTime(activity.time);
  return { id: 'use:' + (variant ? variant.id + ':' : '') + activity.id, name: activity.name, type: 'utility',
    ...(time ? { activation: time } : {}),
    ...(activity.uses ? { uses: independentActivityUses(activity.uses) } : {}),
    description: [activityDescription(activity), activity.use.duration, variant?.name].filter(Boolean).join(' · '),
    configuration: {
      ...(activity.time ? { activation: { type: activity.time } } : {}),
      consumption: [
        ...(activity.quantity ? [{ type: 'itemQuantity', value: String(activity.quantity) }] : []),
        ...(activity.use.charges === undefined ? [] : [{ type: 'itemUses', value: String(activity.use.charges) }]),
        ...(activity.costs ?? []).map(consumption),
      ],
    },
  };
}
