import type { DerivedSheet, InventoryLine } from 'rules-engine';
import type { TidyItemSheetData } from '../tidy';

import { activityTime, activityDescription } from './item-activity-presentation';
import { independentActivityUses, sharedActivityUses } from './activity-resources';
type Activity = NonNullable<TidyItemSheetData['activities']>[number];

export type InventoryActivityAction = { kind: 'attack' | 'use' | 'scroll' | 'summon' } | { kind: 'spell'; spellId: string } | { kind: 'named'; activityId: string };

/** Apenas capacidades da instância derivadas pelo motor; nunca interpretar a descrição como regra. */
export function inventoryActivities(line: InventoryLine, attack: DerivedSheet['attacks'][number] | undefined): Activity[] {
  const rows: Activity[] = [];
  if (attack?.instanceId === line.instanceId) {
    const bonus = attack.damage.bonus.total;
    rows.push({ id: 'attack', name: attack.name, type: 'attack',
      damage: attack.damage.dice + (bonus === 0 ? '' : bonus > 0 ? `+${bonus}` : String(bonus)) + ' ' + attack.damage.type });
  }
  if (line.use) {
    const { use } = line;
    const cost = use.charges === undefined ? '' : `Cargas: ${use.charges}${use.maxCharges !== undefined ? `–${use.maxCharges}` : ''}.`;
    rows.push({ id: 'use', name: 'Usar item', type: 'utility', ...(use.charges !== undefined && use.charges > 0 && line.charges ? { uses: sharedActivityUses(line.charges) } : {}), description: [cost, use.options.length ? 'Opções: ' + use.options.join(', ') : ''].filter(Boolean).join(' ') });
  }
  for (const activity of line.activities ?? []) {
    const time = activityTime(activity.time);
    rows.push({ id: 'use:' + activity.id, name: activity.name, type: 'utility',
      ...(time ? { activation: time } : {}),
      ...(activity.uses ? { uses: independentActivityUses(activity.uses) } : activity.use.charges !== undefined && line.charges ? { uses: sharedActivityUses(line.charges) } : {}),
      description: [activityDescription(activity), activity.uses && activity.use.charges !== undefined && line.charges ? `Cargas compartilhadas: ${line.charges.available}/${line.charges.max}` : undefined].filter(Boolean).join(' · '),
    });
  }
  if (line.summon) {
    rows.push({ id: 'summon', name: 'Invocar criatura', type: 'summon',
      ...(line.charges ? { uses: sharedActivityUses(line.charges) } : {}),
      description: `Até ${line.summon.range} ft${line.summon.duration ? ' · ' + line.summon.duration : ''}` });
  }
  if (line.scroll?.spell != null) {
    rows.push({ id: 'scroll', name: line.scroll.spell, type: 'cast', description: line.scroll.problem ?? 'Ler pergaminho' });
  }
  for (const spell of line.charges?.spells ?? line.spells ?? []) {
    const id = 'spell:' + spell.spellId;
    if (rows.some(row => row.id === id)) continue;
    const costs = spell.costs.map(cost => `${cost.level}º círculo — ${cost.charges} carga(s)`).join('; ');
    rows.push({ id, name: spell.name, type: 'cast', ...(line.charges && spell.costs.some(cost => cost.charges > 0) ? { uses: sharedActivityUses(line.charges) } : {}), description: [costs, spell.note].filter(Boolean).join('. ') });
  }
  return rows;
}

export function resolveInventoryActivity(line: InventoryLine, attack: DerivedSheet['attacks'][number] | undefined, id: string): InventoryActivityAction | undefined {
  if (!inventoryActivities(line, attack).some(row => row.id === id)) return undefined;
  if (id === 'attack' || id === 'use' || id === 'scroll' || id === 'summon') return { kind: id };
  if (id.startsWith('use:') && line.activities?.some(activity => activity.id === id.slice(4))) return { kind: 'named', activityId: id.slice(4) };
  if (id.startsWith('spell:')) return { kind: 'spell', spellId: id.slice(6) };
  return undefined;
}
