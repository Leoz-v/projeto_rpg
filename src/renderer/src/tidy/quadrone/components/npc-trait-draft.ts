import type { Creature } from 'rules-engine/schemas';
import { conditionLabel, damageLabel, senseLabel } from '../labels';
import type { TraitPill } from './ActorTraitListEntry';

export type NpcDraftEffect = Creature['effects'][number];
type SidebarEffect = Extract<NpcDraftEffect, { type: 'grant_sense' | 'resistance' | 'vulnerability' | 'immunity' | 'damage_reduction' | 'damage_absorption' }>;
export type NpcEffectCategory = 'senses' | 'resistance' | 'damageImmunity' | 'conditionImmunity' | 'vulnerability' | 'damageModification';

export function npcEffectCategory(effect: NpcDraftEffect): NpcEffectCategory | undefined {
  switch (effect.type) {
    case 'grant_sense': return 'senses';
    case 'resistance': return 'resistance';
    case 'vulnerability': return 'vulnerability';
    case 'immunity': return effect.damageType !== undefined ? 'damageImmunity' : effect.condition !== undefined ? 'conditionImmunity' : undefined;
    case 'damage_reduction':
    case 'damage_absorption': return 'damageModification';
    default: return undefined;
  }
}

export function npcDraftEffectRows(draft: Creature, category: NpcEffectCategory) {
  return (draft.effects ?? []).flatMap((effect, index): { effect: SidebarEffect; index: number }[] => {
    if (effect.type !== 'grant_sense' && effect.type !== 'resistance' && effect.type !== 'vulnerability' &&
        effect.type !== 'immunity' && effect.type !== 'damage_reduction' && effect.type !== 'damage_absorption') return [];
    return npcEffectCategory(effect) === category ? [{ effect, index }] : [];
  });
}

export function defaultNpcDraftEffect(category: NpcEffectCategory, absorption = false): NpcDraftEffect {
  switch (category) {
    case 'senses': return { type: 'grant_sense', sense: 'darkvision', range: 60 };
    case 'resistance': return { type: 'resistance', damageType: 'fire' };
    case 'vulnerability': return { type: 'vulnerability', damageType: 'fire' };
    case 'damageImmunity': return { type: 'immunity', damageType: 'fire' };
    case 'conditionImmunity': return { type: 'immunity', condition: 'poisoned' };
    case 'damageModification': return absorption ? { type: 'damage_absorption', damageType: 'fire' } : { type: 'damage_reduction', damageType: 'fire', amount: '1' };
  }
}

/** Change just the selected declaration, never the effective defenses or the
 * effects on traits, inventory items, and other sources. */
export function updateNpcDraftEffect(draft: Creature, index: number, next?: NpcDraftEffect): Creature {
  if (draft.effects?.[index] === undefined) return draft;
  return { ...draft, effects: (draft.effects ?? []).flatMap((effect, i) => i === index ? next === undefined ? [] : [next] : [effect]) };
}

function effectPill(effect: NpcDraftEffect, source?: string): TraitPill | undefined {
  const conditional = effect.when !== undefined;
  const suffix = conditional ? ' (condicional)' : '';
  const title = [source, effect.note, conditional ? 'Condição declarada; confira os efeitos avançados.' : undefined].filter(Boolean).join(' · ') || undefined;
  switch (effect.type) {
    case 'grant_sense': return { label: senseLabel(effect.sense) + (effect.magicalDarkness ? ' (escuridão mágica)' : '') + suffix, sign: effect.extend ? '+' : undefined, value: effect.range, units: 'ft', title };
    case 'resistance':
    case 'vulnerability': return { label: damageLabel(effect.damageType) + suffix, title };
    case 'immunity': return effect.damageType !== undefined ? { label: damageLabel(effect.damageType) + suffix, title }
      : effect.condition !== undefined ? { label: conditionLabel(effect.condition) + suffix, title } : undefined;
    case 'damage_reduction': return { label: damageLabel(effect.damageType) + suffix, sign: '-', value: effect.amount, title };
    case 'damage_absorption': return { label: 'Absorção: ' + damageLabel(effect.damageType) + suffix, title };
    default: return undefined;
  }
}

/** Present declared draft data, not a calculation of effective defenses.
 * Trait-sourced declarations retain attribution and stay read-only here. */
export function npcDraftEffectPills(draft: Creature, category: NpcEffectCategory): TraitPill[] {
  const from = (effects: readonly NpcDraftEffect[], source?: string) => effects.flatMap(effect => {
    if (npcEffectCategory(effect) !== category) return [];
    const pill = effectPill(effect, source);
    return pill ? [pill] : [];
  });
  return [...from(draft.effects ?? []), ...draft.traits.flatMap(trait => from(trait.effects ?? [], 'Traço: ' + trait.name))];
}
