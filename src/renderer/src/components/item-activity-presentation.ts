import type { ItemActivity, InventoryActivityLine } from 'rules-engine';
import type { TidyItemSheetData } from '../tidy';

const times = { action: 'Ação', bonus: 'Ação bônus', reaction: 'Reação', minute: 'Minuto', hour: 'Hora', special: 'Especial' } as const;
const activation = { carried: 'Carregado', equipped: 'Equipado', attuned: 'Sintonizado' } as const;

export function activityTime(time: ItemActivity['time']): string | undefined {
  return time === undefined ? undefined : times[time];
}

export function activityDescription(activity: ItemActivity | InventoryActivityLine): string {
  const use = activity.use;
  return [activation[activity.activation], activity.quantity ? `Consome ${activity.quantity} unidade(s)` : undefined,
    use.charges !== undefined ? `Cargas: ${use.charges}${use.maxCharges !== undefined ? '–' + String(use.maxCharges) : ''}` : undefined,
    'problem' in activity ? activity.problem : undefined].filter(Boolean).join(' · ');
}

export function definitionActivity(activity: ItemActivity, variant?: { id: string; name: string }): NonNullable<TidyItemSheetData['activities']>[number] {
  const time = activityTime(activity.time);
  return { id: 'use:' + (variant ? variant.id + ':' : '') + activity.id, name: activity.name, type: 'utility',
    ...(time ? { activation: time } : {}),
    description: [activityDescription(activity), activity.use.duration, variant?.name].filter(Boolean).join(' · '),
    configuration: {
      ...(activity.time ? { activation: { type: activity.time } } : {}),
      consumption: [
        ...(activity.quantity ? [{ type: 'itemQuantity', value: String(activity.quantity) }] : []),
        ...(activity.use.charges === undefined ? [] : [{ type: 'itemUses', value: String(activity.use.charges) }]),
      ],
    },
  };
}
