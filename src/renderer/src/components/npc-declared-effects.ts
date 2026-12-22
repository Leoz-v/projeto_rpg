import type { Creature, Effect } from 'rules-engine/schemas';
import { describeEffect } from './effect-forms';
import { summarizeEffectChanges } from './actor-effect-summary';
import type { VisualEffectEntry } from './active-effects-model';

export type DeclaredNpcEffect = { row: VisualEffectEntry; index?: number };
/** Declarations are not evaluated runtime effects. Trait effects remain
 * attributed to the trait and cannot be edited as independent documents. */
export function npcDeclaredEffects(creature: Creature): DeclaredNpcEffect[] {
  const row = (id: string, name: string, source: string, effects: readonly Effect[]): VisualEffectEntry => ({
    id, name, sourceLabel: source, category: 'passive', icon: 'resistance', tint: '#8cc3bb',
    durationLabel: '—', rulesReference: true, changes: summarizeEffectChanges(effects),
    pills: [{ label: 'Regra declarada do bloco' }, ...(effects.some(effect => effect.when !== undefined) ? [{ label: 'Condicional' }] : [])],
  });
  return [
    ...creature.effects.map((effect, index) => ({ row: row('npc-rule:' + String(index), describeEffect(effect), 'Bloco', [effect]), index })),
    ...creature.traits.flatMap(trait => trait.effects.length ? [{ row: row('npc-trait-rule:' + trait.id, trait.name, trait.name, trait.effects) }] : []),
  ];
}
